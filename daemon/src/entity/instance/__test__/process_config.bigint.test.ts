import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ProcessConfig } from "../process_config";

// Upstream fix #2400 — BigInt-safe config editor serialization.
// velocity.toml (type "toml") is parsed with integersAsBigInt, and values can
// come back through the panel as strings/numbers that convertTomlWriteValues
// turns into real BigInt. JSON.stringify on a BigInt-containing structure used
// to crash with "Do not know how to serialize a BigInt"; the safe stringify
// pins bigint to its decimal string form.

let tmpDir: string;

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcsm-process-config-test-"));
});

afterEach(() => {
  fs.removeSync(tmpDir);
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcsm-process-config-test-"));
});

const makeConfig = (fileName: string, type: string) =>
  new ProcessConfig({
    fileName,
    redirect: fileName,
    path: path.join(tmpDir, fileName),
    type,
    info: null,
    fromLink: null
  });

describe("ProcessConfig BigInt-safe serialization (#2400)", () => {
  it("writes a toml config containing BigInt values without crashing", () => {
    const config = makeConfig("velocity.toml", "toml");
    const bigValue = BigInt("9223372036854775807");
    expect(() =>
      config.write({ advanced: { "endkind": bigValue, nested: { n: bigValue } } })
    ).not.toThrow();
    const text = fs.readFileSync(path.join(tmpDir, "velocity.toml"), "utf-8");
    expect(text).toContain("9223372036854775807");
  });

  it("writes a json config containing BigInt values without crashing", () => {
    const config = makeConfig("config.json", "json");
    expect(() =>
      config.write({ port: BigInt("9223372036854775807"), name: "server" })
    ).not.toThrow();
    const text = fs.readFileSync(path.join(tmpDir, "config.json"), "utf-8");
    expect(text).toContain("9223372036854775807");
  });

  it("leaves non-BigInt toml output unchanged", () => {
    const config = makeConfig("server.toml", "toml");
    // Mirror the real round-trip shape: read() converts every number into a
    // "<__float__>" string, so write() receives strings back, not raw numbers.
    config.write({
      bind: "0.0.0.0:25565",
      port: "<__float__>25577.0",
      ratio: "<__float__>1.5"
    });
    const text = fs.readFileSync(path.join(tmpDir, "server.toml"), "utf-8");
    expect(text).toContain('bind = "0.0.0.0:25565"');
    expect(text).toContain("port = 25577");
    expect(text).toContain("ratio = 1.5");
  });

  it("round-trips a toml bigint through read and write", () => {
    const file = path.join(tmpDir, "velocity.toml");
    fs.writeFileSync(
      file,
      "[servers.try]\nn = 9223372036854775807\n",
      "utf-8"
    );
    const config = makeConfig("velocity.toml", "toml");
    const readBack = config.read();
    expect(readBack.servers.try.n).toBe("<__long__>9223372036854775807");
    expect(() => config.write(readBack)).not.toThrow();
    const text = fs.readFileSync(file, "utf-8");
    expect(text).toContain("9223372036854775807");
  });
});
