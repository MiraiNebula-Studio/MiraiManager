import { describe, expect, it, vi, beforeEach } from "vitest";

// Node-scoped read routes open to node:view holders, filtered to the
// caller's allowedNodes when the caller is not an administrator.

vi.mock("../service/user_service", () => ({
  default: { getInstance: vi.fn() }
}));
vi.mock("../service/passport_service", () => ({ getUserFromCtx: vi.fn() }));
vi.mock("../service/remote_command", () => ({ default: vi.fn() }));
vi.mock("../service/remote_service", () => ({
  default: {
    services: new Map<string, any>([
      ["d1", { uuid: "d1", available: true, config: { ip: "1", port: 1, prefix: "", remarks: "one" } }],
      ["d2", { uuid: "d2", available: false, config: { ip: "2", port: 2, prefix: "", remarks: "two" } }]
    ])
  }
}));
vi.mock("../middleware/permission", () => ({
  default: (cfg: any) => async (ctx: any, next: any) => {
    // Simulate the dual-track gate: caller from ctx.__caller.
    const caller = ctx.__caller;
    const passes =
      caller &&
      (caller.permission >= (cfg.level ?? 0) ||
        (cfg.points ?? []).every((p: string) => caller.permissionPoints?.includes(p)));
    if (!passes) {
      ctx.status = 403;
      return;
    }
    await next();
  }
}));
vi.mock("../middleware/validator", () => ({ default: () => async (_c: any, n: any) => await n() }));
vi.mock("../service/log", () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));
vi.mock("../service/operation_logger", () => ({
  operationLogger: { log: vi.fn(), info: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({}))
}));

import daemonRouter from "../routers/daemon_router";
import { getUserFromCtx } from "../service/passport_service";

function makeCtx(caller: any, query: any = {}): any {
  return {
    __caller: caller,
    request: { header: {}, query },
    query,
    body: undefined as any,
    status: 200,
    session: {}
  };
}

async function get(path: string, ctx: any): Promise<void> {
  const layers = (daemonRouter as any).stack as Array<any>;
  const full = "/service" + path;
  for (const layer of layers) {
    if (!layer.methods?.includes("GET")) continue;
    if (layer.match(full)) {
      for (const mw of layer.stack) {
        await mw(ctx, async () => {});
      }
      return;
    }
  }
  throw new Error(`no route ${full}`);
}

describe("daemon_router — node visibility", () => {
  beforeEach(() => {
    vi.mocked(getUserFromCtx).mockImplementation((ctx: any) => ctx.__caller);
  });

  it("admin sees all nodes", async () => {
    const ctx = makeCtx({ uuid: "a", permission: 10 });
    await get("/remote_services_list", ctx);
    expect(ctx.body.map((n: any) => n.uuid).sort()).toEqual(["d1", "d2"]);
  });

  it("node:view holder sees only granted nodes", async () => {
    const ctx = makeCtx({
      uuid: "u",
      permission: 1,
      permissionPoints: ["node:view"],
      allowedNodes: ["d2"]
    });
    await get("/remote_services_list", ctx);
    expect(ctx.body.map((n: any) => n.uuid)).toEqual(["d2"]);
  });

  it("node:view holder without grants sees nothing", async () => {
    const ctx = makeCtx({ uuid: "u", permission: 1, permissionPoints: ["node:view"] });
    await get("/remote_services_list", ctx);
    expect(ctx.body).toEqual([]);
  });

  it("plain user without points is rejected", async () => {
    const ctx = makeCtx({ uuid: "u", permission: 1 });
    await get("/remote_services_list", ctx);
    expect(ctx.status).toBe(403);
  });

  it("remote_services_system filters the same way", async () => {
    const ctx = makeCtx({
      uuid: "u",
      permission: 1,
      permissionPoints: ["node:view"],
      allowedNodes: ["d1"]
    });
    await get("/remote_services_system", ctx);
    // RemoteRequest mocked → request() throws → d1 skipped, but no 403.
    expect(ctx.status).toBe(200);
    expect(ctx.body).toEqual([]);
  });

  it("super admin passes regardless of numeric level", async () => {
    const ctx = makeCtx({ uuid: "s", permission: 0, permissionPoints: ["*"] });
    await get("/remote_services_list", ctx);
    expect(ctx.body.map((n: any) => n.uuid).sort()).toEqual(["d1", "d2"]);
  });
});
