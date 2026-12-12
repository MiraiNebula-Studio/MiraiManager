import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import fs from "fs-extra";
import path from "path";
import os from "os";

// Seam mocks — vi.mock specifiers resolve relative to THIS test file
// (src/service/__test__/), NOT to the importing module:
//   "../../common/system_storage" → src/common/system_storage ✓
//   "../log"                      → src/service/log ✓
vi.mock("../../common/system_storage", () => {
  return {
    default: {
      store: vi.fn()
    }
  };
});
vi.mock("../log", () => ({ default: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { InstanceConfigFlushGuard } from "../instance_config_flush_guard";
import StorageSubsystem from "../../common/system_storage";
import { StorageSubsystem as commonStorage } from "mcsmanager-common";

const DATA_PATH = path.join(os.tmpdir(), "mcs-fg-test-data");
const storeMock = StorageSubsystem.store as unknown as ReturnType<typeof vi.fn>;

function configPath(uuid: string) {
  return path.join(DATA_PATH, "InstanceConfig", `${uuid}.json`);
}

function writeExternal(uuid: string, body: string) {
  fs.mkdirsSync(path.dirname(configPath(uuid)));
  fs.writeFileSync(configPath(uuid), body, "utf-8");
}

describe("InstanceConfigFlushGuard (#2346 external-edit guard)", () => {
  beforeEach(() => {
    storeMock.mockClear();
    // Redirect DATA_PATH via process.cwd(): StorageSubsystem.DATA_PATH is
    // computed at import time from cwd. Spawn isolation is overkill here —
    // instead point the guard's module at our tmp dir by monkey-patching the
    // static through a fresh import each run is not possible, so we chdir.
    process.chdir(os.tmpdir());
    fs.mkdirsSync(path.join(DATA_PATH, "InstanceConfig"));
    // The guard imports DATA_PATH from mcsmanager-common's StorageSubsystem
    // (module-level static). Patch THAT module instance, not the daemon-local
    // wrapper's: vitest treats "mcsmanager-common" (alias → common/src) and
    // "../../common/system_storage" as separate module graphs.
    Object.defineProperty(commonStorage, "DATA_PATH", {
      value: DATA_PATH,
      configurable: true
    });
    InstanceConfigFlushGuard.baselines.clear();
  });
  afterEach(() => {
    fs.rmSync(DATA_PATH, { recursive: true, force: true });
    InstanceConfigFlushGuard.baselines.clear();
  });

  it("skips flush and warns when file was externally edited", () => {
    writeExternal("uuid-a", `{"external": true}`);
    // Daemon believes its baseline matches the external file (it read it at boot)
    InstanceConfigFlushGuard.refreshBaseline("uuid-a");
    writeExternal("uuid-a", `{"external": "EDITED BY HAND"}`);
    const ok = InstanceConfigFlushGuard.store("uuid-a", { external: false });
    expect(ok).toBe(false);
    expect(StorageSubsystem.store).not.toHaveBeenCalled();
  });

  it("writes and refreshes baseline on normal flush", () => {
    writeExternal("uuid-b", `{"v": 1}`);
    InstanceConfigFlushGuard.refreshBaseline("uuid-b");
    const ok = InstanceConfigFlushGuard.store("uuid-b", { v: 2 });
    expect(ok).toBe(true);
    expect(StorageSubsystem.store).toHaveBeenCalledTimes(1);
    // baseline refreshed: second flush right away is still safe
    expect(InstanceConfigFlushGuard.isFlushSafe("uuid-b")).toBe(true);
  });

  it("panel-edit then flush does not trip the guard", () => {
    // Panel edits are daemon-owned writes routed through the guard: the
    // baseline is refreshed on every successful store, so the NEXT flush
    // must not treat the panel edit as external.
    writeExternal("uuid-c", `{"v": 1}`);
    InstanceConfigFlushGuard.refreshBaseline("uuid-c");
    // panel edit lands (external to the guard's view but coordinated):
    // daemon applies it in memory then flushes via guard
    const ok = InstanceConfigFlushGuard.store("uuid-c", { v: 2 });
    expect(ok).toBe(true);
    // later daemon flush of the same config — safe because baseline tracked
    // the panel-era write
    expect(InstanceConfigFlushGuard.isFlushSafe("uuid-c")).toBe(true);
  });

  it("missing file is flushable (recreate)", () => {
    InstanceConfigFlushGuard.refreshBaseline("uuid-d");
    fs.rmSync(configPath("uuid-d"), { force: true });
    expect(InstanceConfigFlushGuard.isFlushSafe("uuid-d")).toBe(true);
  });
});
