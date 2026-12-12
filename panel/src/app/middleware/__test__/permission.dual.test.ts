import { describe, expect, it, vi, beforeEach } from "vitest";

// The permission middleware evaluates: speed limit → API key branch → token
// check → dual-track authorization (points OR numeric level). These tests
// drive the middleware with a mocked user store and assert the decision.

vi.mock("../../service/user_service", () => ({
  default: { getInstance: vi.fn() }
}));
vi.mock("../../service/passport_service", () => ({
  getUuidByApiKey: vi.fn(),
  ILLEGAL_ACCESS_KEY: "illegal",
  isAjax: vi.fn(() => true),
  logout: vi.fn((ctx: any) => ctx)
}));
vi.mock("../service/log", () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));
vi.mock("../../setting", () => ({ systemConfig: { enableApiKey: true } }));
vi.mock("../../utils/integration_test_mode", () => ({
  isUnsafeIntegrationTestRequest: vi.fn(() => false)
}));

import permission from "../permission";
import userSystem from "../../service/user_service";
import { getUuidByApiKey } from "../../service/passport_service";

function makeCtx(over: Partial<any> = {}): any {
  return {
    session: { login: true, uuid: "u1", userName: "alice", token: "t" },
    request: { header: {}, query: { token: "t" } },
    query: { token: "t" },
    ip: "127.0.0.1",
    status: 200,
    body: undefined as any,
    ...over
  };
}

async function run(cfg: any, ctx: any) {
  let nextCalled = false;
  const mw = permission(cfg);
  await mw(ctx, async () => {
    nextCalled = true;
  });
  return nextCalled;
}

describe("permission middleware — dual-track authorization", () => {
  beforeEach(() => {
    vi.mocked(userSystem.getInstance).mockReset();
    vi.mocked(getUuidByApiKey).mockReset();
  });

  it("legacy numeric admin passes a level gate without points", async () => {
    vi.mocked(userSystem.getInstance).mockReturnValue({ permission: 10 } as any);
    const ctx = makeCtx();
    expect(await run({ level: 10 }, ctx)).toBe(true);
  });

  it("point holder passes a level gate they would fail numerically", async () => {
    vi.mocked(userSystem.getInstance).mockReturnValue({
      permission: 1,
      permissionPoints: ["settings:write"]
    } as any);
    const ctx = makeCtx();
    expect(await run({ level: 10, points: ["settings:write"] }, ctx)).toBe(true);
  });

  it("neither track passes → 403", async () => {
    vi.mocked(userSystem.getInstance).mockReturnValue({
      permission: 1,
      permissionPoints: ["market:manage"]
    } as any);
    const ctx = makeCtx();
    expect(await run({ level: 10, points: ["settings:write"] }, ctx)).toBe(false);
    expect(ctx.status).toBe(403);
  });

  it("super admin passes regardless of level", async () => {
    vi.mocked(userSystem.getInstance).mockReturnValue({
      permission: 0,
      permissionPoints: ["*"]
    } as any);
    const ctx = makeCtx();
    expect(await run({ level: 10, points: ["user:manage"] }, ctx)).toBe(true);
  });

  it("banned user is logged out even with points", async () => {
    vi.mocked(userSystem.getInstance).mockReturnValue({
      permission: -1,
      permissionPoints: ["*"]
    } as any);
    const ctx = makeCtx();
    expect(await run({ level: 10, points: ["user:manage"] }, ctx)).toBe(false);
  });

  it("level 10 exact-comparison routes admit super admin (compat 100)", async () => {
    vi.mocked(userSystem.getInstance).mockReturnValue({ permission: 100 } as any);
    const ctx = makeCtx();
    expect(await run({ level: 10 }, ctx)).toBe(true);
  });

  it("API key holder is evaluated with the same dual track", async () => {
    vi.mocked(getUuidByApiKey).mockReturnValue({
      permission: 1,
      permissionPoints: ["settings:write"]
    } as any);
    const ctx = makeCtx({
      request: { header: { "x-request-api-key": "abc123" }, query: {} },
      session: {}
    });
    expect(await run({ level: 10, points: ["settings:write"] }, ctx)).toBe(true);
  });

  it("API key super admin bypasses ONLY_ADMIN restriction", async () => {
    vi.mocked(getUuidByApiKey).mockReturnValue({
      permission: 1,
      permissionPoints: ["*"]
    } as any);
    const { systemConfig } = await import("../../setting");
    (systemConfig as any).enableApiKey = "ONLY_ADMIN";
    const ctx = makeCtx({
      request: { header: { "x-request-api-key": "abc123" }, query: {} },
      session: {}
    });
    expect(await run({ level: 10, points: ["user:manage"] }, ctx)).toBe(true);
    (systemConfig as any).enableApiKey = true;
  });

  it("no session → denied", async () => {
    const ctx = makeCtx({ session: {} });
    expect(await run({ level: 1 }, ctx)).toBe(false);
  });

  it("null level passes through (public route)", async () => {
    const ctx = makeCtx({ session: {} });
    expect(await run({ level: null, token: false }, ctx)).toBe(true);
  });
});
