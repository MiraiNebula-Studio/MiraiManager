import { beforeEach, describe, expect, it, vi } from "vitest";

// OOBE: after a fresh-install MiraiAccount bootstrap provisions the FIRST
// user (the super administrator), the callback redirects back into the
// install wizard (#/install?sso_password_setup=1) instead of the generic
// SSO landing, so the operator sets the rescue password right there. With
// more users present (non-OOBE bootstrap), the generic landing stays.
const systemConfigState: any = {};
const saveSystemConfigImpl = vi.hoisted(() => vi.fn());
vi.mock("../setting", () => ({
  systemConfig: systemConfigState,
  saveSystemConfig: saveSystemConfigImpl
}));
const userObjects = vi.hoisted(() => new Map<string, any>());
const createImpl = vi.hoisted(() => vi.fn());
const bindSsoImpl = vi.hoisted(() => vi.fn(async () => undefined));
const loginSuccessImpl = vi.hoisted(() => vi.fn());
const redirectImpl = vi.hoisted(() => vi.fn());

vi.mock("../service/user_service", () => ({
  default: {
    objects: userObjects,
    existUserName: vi.fn(() => false),
    validateUserName: vi.fn((n: string) => n.length > 0),
    create: createImpl,
    bindSso: bindSsoImpl,
    getUserBySsoSub: vi.fn(() => null),
    getUserByUserName: vi.fn(() => null)
  },
  TwoFactorError: class TwoFactorError extends Error {}
}));
vi.mock("../service/permission_service", () => ({
  isSuperAdmin: vi.fn(() => false),
  hasAccess: vi.fn(() => true)
}));
vi.mock("../service/sso_service", () => ({
  exchangeCode: vi.fn(async () => ({ idToken: "tok", tokenSet: {} })),
  handleOIDCCallback: vi.fn(async () => ({ sub: "oauth2:77", claims: { preferred_username: "admin", nonce: "nonce-123" } })),
  decodeIdToken: vi.fn(() => ({ sub: "oauth2:77", preferred_username: "admin", nonce: "nonce-123" })),
  getCallbackUrl: vi.fn(() => "http://localhost:23333/api/auth/sso/callback"),
  verifyIssuer: vi.fn(async () => undefined)
}));
vi.mock("../service/passport_service", () => ({
  loginSuccess: loginSuccessImpl,
  getUserFromCtx: vi.fn(() => null)
}));

function makeCallbackCtx() {
  const ctx = {
    status: 200,
    body: undefined,
    session: {
      save: () => undefined,
      ssoState: 'st-123',
      ssoCodeVerifier: 'ver-123',
      ssoRedirectUri: 'http://localhost:23333/api/auth/sso/callback',
      ssoNonce: 'nonce-123',
      ssoTimestamp: Date.now(),
      ssoBootstrapSuper: Date.now()
    },
    query: {},
    url: "http://localhost:23333/api/auth/sso/callback?code=auth-code&state=st-123",
    path: "/auth/sso/callback?code=auth-code&state=st-123",
    method: "GET",
    ip: "127.0.0.1",
    header: {},
    request: { header: {}, query: { code: "auth-code", state: "st-123" } }
  } as any;
  ctx.href = "http://localhost:23333/api/auth/sso/callback?code=auth-code&state=st-123";
  ctx.redirect = (target: string) => {
    ctx.header = ctx.header ?? {};
    (ctx as any)._redirect = target;
  };
  return ctx;
}

describe("bootstrap callback OOBE redirect", () => {
  beforeEach(() => {
    userObjects.clear();
    createImpl.mockReset();
    loginSuccessImpl.mockClear();
    redirectImpl.mockClear();
    systemConfigState.ssoEnabled = true;
  });

  it("first user (fresh install) redirects into the install wizard", async () => {
    createImpl.mockImplementation(async () => {
      const u: any = { uuid: "u-new", userName: "admin", permission: 100, permissionPoints: ["*"] };
      userObjects.set(u.uuid, u);
      return u;
    });
    const { default: router } = await import("../routers/sso_router");
    const ctx = makeCallbackCtx();
    const layers = (router as any).stack as Array<any>;
    let handler: any = null;
    for (const layer of layers) {
      if (!layer.methods?.includes("GET")) continue;
      if (layer.match("/auth/sso/callback")) handler = layer.stack;
    }
    expect(handler).toBeTruthy();
    for (const mw of handler) { await mw(ctx, async () => {}); }
    const target = String((ctx as any)._redirect ?? "");
    if (!target) throw new Error("no redirect; body=" + JSON.stringify(ctx.body));
    expect(target.replace(/^\//, "")).toBe("#/install?sso_password_setup=1");
    expect(loginSuccessImpl).toHaveBeenCalledWith(ctx, "admin");
  });

  it("non-OOBE bootstrap keeps the generic SSO landing", async () => {
    // one existing user already; bootstrap creates the second
    userObjects.set("u-old", { uuid: "u-old", userName: "old", permission: 1, permissionPoints: [] });
    createImpl.mockImplementation(async () => {
      const u: any = { uuid: "u-new2", userName: "admin2", permission: 100, permissionPoints: ["*"] };
      userObjects.set(u.uuid, u);
      return u;
    });
    const { default: router } = await import("../routers/sso_router");
    const ctx = makeCallbackCtx();
    const layers = (router as any).stack as Array<any>;
    let handler: any = null;
    for (const layer of layers) {
      if (!layer.methods?.includes("GET")) continue;
      if (layer.match("/auth/sso/callback")) handler = layer.stack;
    }
    for (const mw of handler) { await mw(ctx, async () => {}); }
    const target = String((ctx as any)._redirect ?? "");
    if (!target) throw new Error("no redirect; body=" + JSON.stringify(ctx.body));
    expect(target.replace(/^\//, "")).toBe("#/sso/callback");
  });
});
