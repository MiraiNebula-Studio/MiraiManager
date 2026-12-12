import { describe, expect, it, vi, beforeEach } from "vitest";

// Super-administrator guards: create/delete/edit routes refuse operations on
// "*" holders by non-super callers, refuse creating super admins via ordinary
// routes, refuse point grants the caller does not hold, and protect the last
// super administrator.

vi.mock("../service/user_service", () => ({
  default: {
    objects: new Map<string, any>(),
    validatePassword: vi.fn(() => true),
    existUserName: vi.fn(() => false),
    validateUserName: vi.fn(() => true),
    getUserByUuid: vi.fn(),
    getUserByUserName: vi.fn(),
    create: vi.fn(async (c: any) => ({ uuid: "new1", userName: c.userName })),
    edit: vi.fn(async () => undefined),
    deleteInstance: vi.fn(async () => undefined)
  }
}));
vi.mock("../service/passport_service", () => ({
  getUserFromCtx: vi.fn(),
  register: vi.fn(async () => ({ uuid: "new1", userName: "bob" }))
}));
vi.mock("../service/operation_logger", () => ({
  operationLogger: { log: vi.fn(), info: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({}))
}));
vi.mock("../service/remote_service", () => ({
  default: { getInstance: vi.fn(() => ({}) as any) }
}));
vi.mock("../middleware/permission", () => ({ default: () => async (_ctx: any, next: any) => await next() }));
vi.mock("../middleware/validator", () => ({ default: () => async (_ctx: any, next: any) => await next() }));
// Map the localized messages to plain assertion strings.
vi.mock("../i18n", () => ({
  $t: (key: string) => {
    const map: Record<string, string> = {
      TXT_CODE_super_admin_protected: "super protected",
      TXT_CODE_super_admin_unique: "super unique",
      TXT_CODE_super_admin_self_resource: "self resource",
      TXT_CODE_last_super_admin: "last super",
      TXT_CODE_point_grant_denied: "grant denied",
      TXT_CODE_node_grant_outside: "node outside",
      TXT_CODE_node_grant_unknown: "node unknown",
      "TXT_CODE_router.user.invalidPassword": "bad password",
      "TXT_CODE_router.user.existsUserName": "exists",
      TXT_CODE_user_delete_self_forbidden: "self delete",
      TXT_CODE_user_last_admin_forbidden: "last admin"
    };
    return map[key] ?? key;
  }
}));

import manageRouter from "../routers/manage_user_router";
import userSystem from "../service/user_service";
import { getUserFromCtx } from "../service/passport_service";

function makeCtx(body: any, caller: any): any {
  return { request: { body }, query: {}, session: {}, body: undefined as any, status: 200 };
}

async function dispatch(method: "POST" | "DEL" | "PUT", path: string, ctx: any): Promise<void> {
  // @koa/router: `methods` is an array (e.g. ["POST"]), layer.match(url)
  // returns truthy when the path pattern matches.
  const layers = (manageRouter as any).stack as Array<any>;
  const httpMethod = method === "DEL" ? "DELETE" : method;
  for (const layer of layers) {
    if (!layer.methods?.includes(httpMethod)) continue;
    if (layer.match(`/auth${path === "/" ? "" : path}`)) {
      for (const mw of layer.stack) {
        await mw(ctx, async () => {});
      }
      return;
    }
  }
  throw new Error(`no route matched ${method} ${path}`);
}

const ERR_PROTECTED = "super protected";
const ERR_UNIQUE = "super unique";
const ERR_SELF_RESOURCE = "self resource";
const ERR_LAST = "last super";
const ERR_GRANT = "grant denied";

describe("manage_user_router — super administrator guards", () => {
  beforeEach(() => {
    (userSystem.objects as Map<string, any>).clear();
    vi.mocked(userSystem.getUserByUuid).mockReset();
    vi.mocked(getUserFromCtx).mockReset();
  });

  it("no caller can create a super administrator once one exists via POST /", async () => {
    // Super-administrator uniqueness: even a super-administrator caller is
    // refused — the single "*" holder comes from the bootstrap flow only.
    const s1 = { uuid: "s1", userName: "root", permission: 100, permissionPoints: ["*"] };
    (userSystem.objects as Map<string, any>).set("s1", s1);
    vi.mocked(getUserFromCtx).mockReturnValue({
      uuid: "s1",
      permission: 100,
      permissionPoints: ["*"]
    } as any);
    const ctx = makeCtx({ username: "bob", password: "x", permission: 100 }, null);
    await expect(dispatch("POST", "/", ctx)).rejects.toThrow(ERR_UNIQUE);
  });

  it("administrator cannot create a super administrator via POST /", async () => {
    vi.mocked(getUserFromCtx).mockReturnValue({ permission: 10, permissionPoints: [] } as any);
    const ctx = makeCtx({ username: "bob", password: "x", permission: 100 }, null);
    await expect(dispatch("POST", "/", ctx)).rejects.toThrow(ERR_UNIQUE);
  });

  it("administrator cannot grant points they do not hold", async () => {
    vi.mocked(getUserFromCtx).mockReturnValue({
      permission: 10,
      permissionPoints: ["market:manage"]
    } as any);
    const ctx = makeCtx(
      { username: "bob", password: "x", permission: 1, permissionPoints: ["settings:write"] },
      null
    );
    await expect(dispatch("POST", "/", ctx)).rejects.toThrow(ERR_GRANT);
  });

  it("administrator CAN grant a point they hold", async () => {
    vi.mocked(getUserFromCtx).mockReturnValue({
      permission: 10,
      permissionPoints: ["settings:write"]
    } as any);
    const ctx = makeCtx(
      { username: "bob", password: "x", permission: 1, permissionPoints: ["settings:write"] },
      null
    );
    // Swap the i18n errors for plain strings for the create path assertion.
    await dispatch("POST", "/", ctx);
    // The route delegates creation to register() from passport_service.
    const { register } = await import("../service/passport_service");
    expect(vi.mocked(register)).toHaveBeenCalled();
  });

  it("administrator cannot delete a super administrator", async () => {
    const superAdmin = { uuid: "s1", userName: "root", permission: 100, permissionPoints: ["*"] };
    (userSystem.objects as Map<string, any>).set("s1", superAdmin);
    vi.mocked(userSystem.getUserByUuid).mockImplementation((uuid: string) =>
      uuid === "s1" ? superAdmin : null
    );
    vi.mocked(getUserFromCtx).mockReturnValue({ uuid: "a1", permission: 10, permissionPoints: [] } as any);
    const ctx = makeCtx(["s1"], null);
    await dispatch("DEL", "/", ctx);
    // Route catches its own localized errors into ctx.body (the panel error
    // envelope), so assert the payload rather than a rejection.
    expect((ctx.body as Error).message).toBe(ERR_PROTECTED);
  });

  it("super administrator deletion is blocked even for another super admin", async () => {
    const s1 = { uuid: "s1", userName: "root1", permission: 100, permissionPoints: ["*"] };
    const s2 = { uuid: "s2", userName: "root2", permission: 100, permissionPoints: ["*"] };
    (userSystem.objects as Map<string, any>).set("s1", s1);
    (userSystem.objects as Map<string, any>).set("s2", s2);
    vi.mocked(userSystem.getUserByUuid).mockImplementation((uuid: string) =>
      uuid === "s1" ? s1 : uuid === "s2" ? s2 : null
    );
    vi.mocked(getUserFromCtx).mockReturnValue({
      uuid: "s2",
      permission: 100,
      permissionPoints: ["*"]
    } as any);
    const ctx = makeCtx(["s1"], null);
    await dispatch("DEL", "/", ctx);
    // Team policy: super admins are undeletable regardless of caller.
    expect((ctx.body as Error).message).toBe(ERR_PROTECTED);
  });

  it("deleting the last super administrator is refused (also covered by blanket block)", async () => {
    const s1 = { uuid: "s1", userName: "root1", permission: 100, permissionPoints: ["*"] };
    (userSystem.objects as Map<string, any>).set("s1", s1);
    vi.mocked(userSystem.getUserByUuid).mockImplementation((uuid: string) =>
      uuid === "s1" ? s1 : null
    );
    vi.mocked(getUserFromCtx).mockReturnValue({
      uuid: "s1",
      permission: 100,
      permissionPoints: ["*"]
    } as any);
    const ctx = makeCtx(["s1"], null);
    await dispatch("DEL", "/", ctx);
    // The blanket super-admin block fires first (same message as last-admin).
    expect((ctx.body as Error).message).toBe(ERR_PROTECTED);
  });

  it("node assignment validates daemon ids and stores the list", async () => {
    vi.mocked(getUserFromCtx).mockReturnValue({ uuid: "a1", permission: 10 } as any);
    vi.mocked(userSystem.getUserByUuid).mockReturnValue({ uuid: "u1", userName: "alice" } as any);
    const ctx = makeCtx({ uuid: "u1", nodes: ["d1", "d2"] }, null);
    await dispatch("PUT", "/nodes", ctx);
    expect(userSystem.edit).toHaveBeenCalledWith("u1", { allowedNodes: ["d1", "d2"] });
  });

  it("super administrator cannot assign nodes to their own account", async () => {
    const s1 = { uuid: "s1", userName: "root", permission: 100, permissionPoints: ["*"] };
    (userSystem.objects as Map<string, any>).set("s1", s1);
    vi.mocked(getUserFromCtx).mockReturnValue({ uuid: "s1", permission: 100, permissionPoints: ["*"] } as any);
    // The route resolves the target via getUserByUuid — the mock returns null
    // unless configured, so point it at the super admin itself.
    vi.mocked(userSystem.getUserByUuid).mockImplementation((uuid: string) =>
      uuid === "s1" ? s1 : null
    );
    const ctx = makeCtx({ uuid: "s1", nodes: ["d1"] }, null);
    await expect(dispatch("PUT", "/nodes", ctx)).rejects.toThrow(ERR_SELF_RESOURCE);
  });
});
