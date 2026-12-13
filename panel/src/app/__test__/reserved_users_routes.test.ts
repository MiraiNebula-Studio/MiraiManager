import { beforeEach, describe, expect, it, vi } from "vitest";

// Reserved user create/edit surfaces: POST /auth passthrough and PUT /auth
// un-reserve credential rule (2026-12-13-reserved-users tasks 2.1). The same
// route-stack dispatch harness as manage_user_super_guard.test.ts.

vi.mock("../service/user_service", () => ({
  default: {
    objects: new Map<string, any>(),
    validatePassword: vi.fn(() => true),
    existUserName: vi.fn(() => false),
    validateUserName: vi.fn(() => true),
    getUserByUuid: vi.fn(),
    getUserByUserName: vi.fn(),
    getInstance: vi.fn(),
    create: vi.fn(async (c: any) => ({ uuid: "new1", userName: c.userName })),
    edit: vi.fn(async () => undefined),
    deleteInstance: vi.fn(async () => undefined)
  }
}));
vi.mock("../service/passport_service", () => ({
  getUserFromCtx: vi.fn(() => ({ uuid: "a1", permission: 10, permissionPoints: [] })),
  register: vi.fn(async () => ({ uuid: "new1", userName: "bob" }))
}));
vi.mock("../service/permission_service", () => ({
  isSuperAdmin: vi.fn((user: any) => Number(user?.permission) >= 100)
}));
vi.mock("../service/operation_logger", () => ({
  operationLogger: { log: vi.fn(), info: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({}))
}));
vi.mock("../middleware/permission", () => ({
  default: () => async (_ctx: any, next: any) => await next()
}));
vi.mock("../middleware/validator", () => ({
  default: () => async (_ctx: any, next: any) => await next()
}));
vi.mock("../i18n", () => ({
  $t: (key: string) => {
    const map: Record<string, string> = {
      TXT_CODE_reserved_unreserve_refused: "unreserve refused",
      TXT_CODE_super_admin_unique: "super unique",
      TXT_CODE_point_grant_denied: "grant denied",
      "TXT_CODE_router.user.invalidPassword": "bad password",
      "TXT_CODE_router.user.existsUserName": "exists"
    };
    return map[key] ?? key;
  }
}));

import manageRouter from "../routers/manage_user_router";
import overviewRouter from "../routers/user_overview_router";
import userSystem from "../service/user_service";
import { register } from "../service/passport_service";

function makeCtx(body: any, query: any = {}): any {
  return {
    request: { body, header: {} },
    query,
    session: {},
    body: undefined as any,
    status: 200,
    ip: "127.0.0.1"
  };
}

async function dispatch(router: any, method: string, path: string, ctx: any): Promise<void> {
  const layers = (router as any).stack as Array<any>;
  const httpMethod = method === "DEL" ? "DELETE" : method;
  for (const layer of layers) {
    if (!layer.methods?.includes(httpMethod)) continue;
    if (layer.match(path)) {
      for (const mw of layer.stack) {
        await mw(ctx, async () => {});
      }
      return;
    }
  }
  throw new Error(`no route matched ${method} ${path}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  (userSystem.objects as Map<string, any>).clear();
  vi.mocked(userSystem.getInstance).mockReset();
});

describe("reserved users — create passthrough (POST /auth)", () => {
  it("stores the reserved flag on an administrator create", async () => {
    const ctx = makeCtx({
      username: "alice",
      password: "Password123!",
      permission: 1,
      reserved: true
    });
    await dispatch(manageRouter, "POST", "/auth", ctx);
    const { register } = await import("../service/passport_service");
    expect(vi.mocked(register)).toHaveBeenCalled();
    // The route applies the flag via edit() after register().
    expect(userSystem.edit).toHaveBeenCalledWith("new1", { reserved: true });
  });

  it("omits the edit call when reserved is not supplied", async () => {
    const ctx = makeCtx({ username: "alice", password: "Password123!", permission: 1 });
    await dispatch(manageRouter, "POST", "/auth", ctx);
    expect(vi.mocked(register)).toHaveBeenCalled();
    const reservedCalls = vi
      .mocked(userSystem.edit)
      .mock.calls.filter((call) => "reserved" in (call[1] as any));
    expect(reservedCalls).toHaveLength(0);
  });

  it("keeps the super-admin uniqueness refusal for reserved creates too", async () => {
    const ctx = makeCtx({
      username: "root2",
      password: "Password123!",
      permission: 100,
      reserved: true
    });
    // Route throws (caught by the panel error middleware in production); the
    // refusal fires before any creation side effect.
    await expect(dispatch(manageRouter, "POST", "/auth", ctx)).rejects.toThrow(
      "super unique"
    );
    expect(vi.mocked(register)).not.toHaveBeenCalled();
  });
});

describe("reserved users — un-reserve credential rule (PUT /auth)", () => {
  function seedTarget(overrides: Record<string, any> = {}) {
    const target = {
      uuid: "u1",
      userName: "alice",
      passWord: "$2a$10$realhash",
      reserved: true,
      permission: 1,
      permissionPoints: [],
      ssoBound: false,
      ssoSub: "",
      instances: [],
      ...overrides
    };
    (userSystem.objects as Map<string, any>).set("u1", target);
    vi.mocked(userSystem.getInstance).mockReturnValue(target as any);
    return target;
  }

  it("refuses clearing the flag on a credential-less placeholder", async () => {
    seedTarget({ passWord: "" });
    const ctx = makeCtx({ uuid: "u1", config: { reserved: false } });
    // The refusal throws before the try block — it propagates out of dispatch
    // (Koa's error middleware formats it in production).
    await expect(dispatch(overviewRouter, "PUT", "/auth", ctx)).rejects.toThrow(
      "unreserve refused"
    );
    expect(userSystem.edit).not.toHaveBeenCalled();
  });

  it("allows clearing the flag when the account holds a real password", async () => {
    seedTarget({ passWord: "$2a$10$realhash" });
    const ctx = makeCtx({ uuid: "u1", config: { reserved: false } });
    await dispatch(overviewRouter, "PUT", "/auth", ctx);
    expect(ctx.body).toBe(true);
    expect(userSystem.edit).toHaveBeenCalled();
  });

  it("allows setting the flag unconditionally", async () => {
    seedTarget({ reserved: false, passWord: "" });
    const ctx = makeCtx({ uuid: "u1", config: { reserved: true } });
    await dispatch(overviewRouter, "PUT", "/auth", ctx);
    expect(ctx.body).toBe(true);
    expect(userSystem.edit).toHaveBeenCalled();
  });

  it("ignores the flag when it is not a false transition on a reserved row", async () => {
    seedTarget({ reserved: false });
    const ctx = makeCtx({ uuid: "u1", config: { reserved: false } });
    await dispatch(overviewRouter, "PUT", "/auth", ctx);
    // Already unreserved: no refusal, edit proceeds (flag unchanged).
    expect(userSystem.edit).toHaveBeenCalled();
  });

  it("register is untouched by the overview router", async () => {
    seedTarget({});
    const ctx = makeCtx({ uuid: "u1", config: { reserved: true } });
    await dispatch(overviewRouter, "PUT", "/auth", ctx);
    expect(vi.mocked(register)).not.toHaveBeenCalled();
  });
});

describe("reserved users — passwordless reserved create (POST /auth)", () => {
  it("accepts an empty password when reserved=true", async () => {
    const ctx = makeCtx({
      username: "place1",
      password: "",
      permission: 1,
      reserved: true
    });
    await dispatch(manageRouter, "POST", "/auth", ctx);
    const { register } = await import("../service/passport_service");
    expect(vi.mocked(register)).toHaveBeenCalledWith(
      expect.anything(),
      "place1",
      "",
      1
    );
  });

  it("still rejects an empty password for a normal (rescue) account", async () => {
    // Make the password policy strict for this case only: an empty password
    // must fail for a non-reserved account.
    vi.mocked(userSystem.validatePassword).mockImplementation(
      (p?: string) => !!p && p.length >= 9
    );
    try {
      const ctx = makeCtx({
        username: "normal1",
        password: "",
        permission: 1,
        reserved: false
      });
      await expect(dispatch(manageRouter, "POST", "/auth", ctx)).rejects.toThrow(
        "bad password"
      );
      expect(vi.mocked(userSystem.create)).not.toHaveBeenCalled();
    } finally {
      vi.mocked(userSystem.validatePassword).mockImplementation(() => true);
    }
  });
});
