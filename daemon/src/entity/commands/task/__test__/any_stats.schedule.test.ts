import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

// Upstream #2400 follow-up: disk-usage scan tuning. The periodic `du` task
// (entity/commands/task/any_stats.ts) must honor:
//   - diskScanEnabled === false  => never call the disk service
//   - diskScanIntervalMinutes    => clamp to [1, 1440], default 15
//   - maxSpace <= 0              => per-instance quota opt-in still applies

// Mock specifiers resolve RELATIVE TO THIS TEST FILE (src/entity/commands/task/__test__):
//   "../../../../service/disk_limit_service" → src/service/disk_limit_service
//   "../../../../entity/config"              → src/entity/config
// (A "../../../..." mock silently misses the module graph and any_stats keeps
// the REAL service — the source of the "spy never called" trap.)
vi.mock("../../../../service/disk_limit_service", () => ({
  default: { checkInstanceDiskSize: vi.fn() }
}));

// Minimal config seam mirroring entity/config.ts Config fields used here.
const configState = {
  diskScanEnabled: true,
  diskScanIntervalMinutes: 15
};

vi.mock("../../../../entity/config", () => ({
  globalConfiguration: { get config() { return configState; } }
}));

import InstanceDiskCheckTask from "../any_stats";
import disk_limit_service from "../../../../service/disk_limit_service";

const diskServiceMock = vi.mocked(disk_limit_service);

const makeInstance = (maxSpace: number) =>
  ({
    config: { docker: { maxSpace } },
    instanceUuid: "test-uuid",
    absoluteCwdPath: () => "/tmp/instance-workspace",
    isGlobalInstance: () => false,
    info: {}
  }) as any;

describe("InstanceDiskCheckTask scheduling (#2400 follow-up)", () => {
  beforeEach(() => {
    diskServiceMock.checkInstanceDiskSize.mockClear();
    vi.useFakeTimers();
    configState.diskScanEnabled = true;
    configState.diskScanIntervalMinutes = 15;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("enqueues a scan for instances with a quota at the default cadence", async () => {
    const task = new InstanceDiskCheckTask();
    const instance = makeInstance(40);
    await task.start(instance);
    // Default 15 min => no tick in the first 14.
    vi.advanceTimersByTime(1000 * 60 * 14);
    expect(diskServiceMock.checkInstanceDiskSize).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000 * 60 * 1);
    expect(diskServiceMock.checkInstanceDiskSize).toHaveBeenCalledTimes(1);
    expect(diskServiceMock.checkInstanceDiskSize).toHaveBeenCalledWith(instance);
    await task.stop(instance);
  });

  it("never scans when diskScanEnabled is false", async () => {
    configState.diskScanEnabled = false;
    const task = new InstanceDiskCheckTask();
    await task.start(makeInstance(40));
    vi.advanceTimersByTime(1000 * 60 * 60);
    expect(diskServiceMock.checkInstanceDiskSize).not.toHaveBeenCalled();
    await task.stop(makeInstance(40));
  });

  it("keeps the per-instance quota opt-in guard", async () => {
    const task = new InstanceDiskCheckTask();
    await task.start(makeInstance(0));
    vi.advanceTimersByTime(1000 * 60 * 30);
    expect(diskServiceMock.checkInstanceDiskSize).not.toHaveBeenCalled();
    await task.stop(makeInstance(0));
  });

  it("clamps the configured interval into [1, 1440] minutes", async () => {
    configState.diskScanIntervalMinutes = 0;
    const task = new InstanceDiskCheckTask();
    const instance = makeInstance(40);
    await task.start(instance);
    // 0 clamps to 1 minute: a scan fires after 60s but not at 59s.
    vi.advanceTimersByTime(1000 * 59);
    expect(diskServiceMock.checkInstanceDiskSize).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000 * 1);
    expect(diskServiceMock.checkInstanceDiskSize).toHaveBeenCalledTimes(1);
    await task.stop(instance);
  });
});
