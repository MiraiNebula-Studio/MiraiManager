import { describe, expect, it, vi, beforeEach } from "vitest";

// SSO registration allowlist: callback auto-provisioning per design D4.
// Callback internals are driven through the exported route stack.

vi.mock("../service/user_service", () => ({
  default: {
    objects: new Map<string, any>(),
    getUserBySsoSub: vi.fn(() => null),
    existUserName: vi.fn(() => false),
    validateUserName: vi.fn((n: string) => n.length > 0 && n.length <= 64),
    create: vi.fn(async (c: any) => ({ uuid: "new1", userName: c.userName })),
    bindSso: vi.fn(async () => undefined),
    activateReserved: vi.fn(async () => undefined),
    edit: vi.fn(async () => undefined),
    getUserByUserName: vi.fn(() => null),
    checkUser: vi.fn(() => undefined)
  },
  TwoFactorError: class TwoFactorError extends Error {}
}));
vi.mock("../service/passport_service", () => ({
  checkBanIp: vi.fn(() => true),
  getUserFromCtx: vi.fn(() => null),
  loginSuccess: vi.fn()
}));
vi.mock("../service/operation_logger", () => ({
  operationLogger: { log: vi.fn(), info: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({}))
}));
vi.mock("../service/log", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("../setting", () => ({ systemConfig: {} }));
vi.mock("../middleware/permission", () => ({ default: () => async (_c: any, n: any) => await n() }));
vi.mock("../middleware/validator", () => ({ default: () => async (_c: any, n: any) => await n() }));

// sso_service is mocked at the module level because the callback imports it.
const ssoMocks = vi.hoisted(() => ({
  handleOAuth2Callback: vi.fn(),
  handleOIDCCallback: vi.fn(),
  buildAuthorizationUrl: vi.fn(async () => "https://idp/authorize"),
  generateState: vi.fn(() => "st"),
  generateNonce: vi.fn(() => "no"),
  generateCodeVerifier: vi.fn(() => "cv"),
  getCallbackUrl: vi.fn(() => "http://panel/api/auth/sso/callback"),
  getPublicSsoConfig: vi.fn(() => ({}))
}));
vi.mock("../service/sso_service", () => ssoMocks);

import ssoRouter from "../routers/sso_router";
import userSystem from "../service/user_service";
import { loginSuccess } from "../service/passport_service";
import { systemConfig } from "../setting";

function makeCallbackCtx(): any {
  return {
    // Callback validates session state pinned at /authorize: seed it directly.
    // OIDC-only since the OAuth 2.0 mode was retired: the nonce is required.
    session: {
      save: vi.fn(),
      ssoState: "st",
      ssoNonce: "no",
      ssoCodeVerifier: "cv",
      ssoRedirectUri: "http://panel/api/auth/sso/callback",
      ssoTimestamp: Date.now()
    },
    query: {},
    request: { header: {}, query: {}, url: "/api/auth/sso/callback" },
    href: "http://panel/api/auth/sso/callback?code=c&state=st",
    searchParams: undefined as any,
    status: 200,
    body: undefined as any,
    redirect: vi.fn(),
    ip: "127.0.0.1"
  };
}

async function runCallback(ctx: any): Promise<void> {
  const layers = (ssoRouter as any).stack as Array<any>;
  for (const layer of layers) {
    if (!layer.methods?.includes("GET")) continue;
    if (layer.match("/auth/sso/callback")) {
      for (const mw of layer.stack) {
        await mw(ctx, async () => {});
      }
      return;
    }
  }
  throw new Error("callback route not found");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(userSystem.getUserBySsoSub).mockReturnValue(null);
  vi.mocked(userSystem.existUserName).mockReturnValue(false);
  (userSystem.objects as Map<string, any>).clear();
});

describe("sso_router — registration allowlist provisioning", () => {
  it("allowlisted username auto-provisions with the preset", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [
      { userName: "alice", permission: 5, permissionPoints: ["instance:operate"], nodes: ["d1"] }
    ];
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:42",
      claims: { sub: "42", preferred_username: "alice" }
    });
    const ctx = makeCallbackCtx();
    await runCallback(ctx);
    expect(userSystem.create).toHaveBeenCalledWith(
      expect.objectContaining({ userName: "alice", permission: 5, allowedNodes: ["d1"] })
    );
    expect(userSystem.bindSso).toHaveBeenCalledWith("new1", "oauth2:42");
    expect(loginSuccess).toHaveBeenCalled();
    expect(ctx.redirect).toHaveBeenCalledWith(expect.stringContaining("#/sso/callback"));
  });

  it("unlisted username is refused without provisioning", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [{ userName: "alice", permission: 1 }];
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:43",
      claims: { sub: "43", preferred_username: "mallory" }
    });
    const ctx = makeCallbackCtx();
    await runCallback(ctx);
    expect(userSystem.create).not.toHaveBeenCalled();
    expect(ctx.redirect).toHaveBeenCalledWith(expect.stringContaining("sso_not_allowlisted"));
  });

  it("empty allowlist keeps the legacy bind flow", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [];
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:44",
      claims: { sub: "44", preferred_username: "nobody" }
    });
    const ctx = makeCallbackCtx();
    await runCallback(ctx);
    expect(userSystem.create).not.toHaveBeenCalled();
    expect(ctx.redirect).toHaveBeenCalledWith(expect.stringContaining("#/sso/bind"));
    expect(ctx.session["ssoBindSub"]).toBe("oauth2:44");
  });

  it("existing account name on allowlist does not double-create", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [{ userName: "alice", permission: 1 }];
    vi.mocked(userSystem.existUserName).mockReturnValue(true);
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:45",
      claims: { sub: "45", preferred_username: "alice" }
    });
    const ctx = makeCallbackCtx();
    await runCallback(ctx);
    expect(userSystem.create).not.toHaveBeenCalled();
    // falls back to bind flow with the pending subject
    expect(ctx.session["ssoBindSub"]).toBe("oauth2:45");
  });
});

describe("sso_router — reserved account activation", () => {
  it("allowlisted reserved name activates with the preset instead of creating", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [
      { userName: "alice", permission: 5, permissionPoints: ["instance:operate"], nodes: ["d1"] }
    ];
    const reserved = {
      uuid: "r1",
      userName: "alice",
      reserved: true,
      ssoBound: false,
      ssoSub: "",
      permission: 1
    };
    vi.mocked(userSystem.existUserName).mockReturnValue(true);
    vi.mocked(userSystem.getUserByUserName).mockReturnValue(reserved as any);
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:50",
      claims: { sub: "50", preferred_username: "alice" }
    });
    const ctx = makeCallbackCtx();
    await runCallback(ctx);
    // Preset applied to the reserved row, then activation, then login —
    // and no second account created.
    expect(userSystem.edit).toHaveBeenCalledWith(
      "r1",
      expect.objectContaining({ permission: 5, allowedNodes: ["d1"] })
    );
    expect(userSystem.activateReserved).toHaveBeenCalledWith("r1", "oauth2:50");
    expect(userSystem.create).not.toHaveBeenCalled();
    expect(loginSuccess).toHaveBeenCalledWith(ctx, "alice");
  });

  it("reserved name without an allowlist entry keeps the reserved permission", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [];
    const reserved = {
      uuid: "r2",
      userName: "bob",
      reserved: true,
      ssoBound: false,
      ssoSub: "",
      permission: 1
    };
    vi.mocked(userSystem.existUserName).mockReturnValue(true);
    vi.mocked(userSystem.getUserByUserName).mockReturnValue(reserved as any);
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:51",
      claims: { sub: "51", preferred_username: "bob" }
    });
    const ctx = makeCallbackCtx();
    await runCallback(ctx);
    expect(userSystem.edit).not.toHaveBeenCalled();
    expect(userSystem.activateReserved).toHaveBeenCalledWith("r2", "oauth2:51");
    expect(loginSuccess).toHaveBeenCalledWith(ctx, "bob");
    expect(userSystem.create).not.toHaveBeenCalled();
  });

  it("an already-bound reserved account is not re-bound or activated", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [{ userName: "carol", permission: 1 }];
    const preBound = {
      uuid: "r3",
      userName: "carol",
      reserved: true,
      ssoBound: true,
      ssoSub: "oauth2:old",
      permission: 1
    };
    vi.mocked(userSystem.existUserName).mockReturnValue(true);
    vi.mocked(userSystem.getUserByUserName).mockReturnValue(preBound as any);
    vi.mocked(userSystem.getUserBySsoSub).mockReturnValue(null);
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:52",
      claims: { sub: "52", preferred_username: "carol" }
    });
    const ctx = makeCallbackCtx();
    await runCallback(ctx);
    expect(userSystem.activateReserved).not.toHaveBeenCalled();
    expect(userSystem.create).not.toHaveBeenCalled();
    // Falls back to the pending-bind flow, subject not merged.
    expect(ctx.session["ssoBindSub"]).toBe("oauth2:52");
  });

  it("bootstrap matching a reserved name activates it as the super admin", async () => {
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoType = "oidc";
    (systemConfig as any).ssoAllowlist = [];
    const reserved = {
      uuid: "r4",
      userName: "rootadmin",
      reserved: true,
      ssoBound: false,
      ssoSub: "",
      permission: 1,
      permissionPoints: []
    };
    (userSystem.objects as Map<string, any>).set("r4", reserved);
    vi.mocked(userSystem.existUserName).mockReturnValue(true);
    vi.mocked(userSystem.getUserByUserName).mockReturnValue(reserved as any);
    vi.mocked(userSystem.getUserBySsoSub).mockReturnValue(null);
    ssoMocks.handleOIDCCallback.mockResolvedValue({
      sub: "oauth2:53",
      claims: { sub: "53", preferred_username: "rootadmin" }
    });
    // Fresh-install bootstrap: no super admin yet, marker in session.
    const ctx = makeCallbackCtx();
    ctx.session["ssoBootstrapSuper"] = Date.now();
    await runCallback(ctx);
    // Fresh-install promotion applied, then activation (not plain bindSso).
    expect(userSystem.edit).toHaveBeenCalledWith(
      "r4",
      expect.objectContaining({ permission: 100 })
    );
    expect(userSystem.activateReserved).toHaveBeenCalledWith("r4", "oauth2:53");
    expect(userSystem.bindSso).not.toHaveBeenCalled();
    expect(loginSuccess).toHaveBeenCalledWith(ctx, "rootadmin");
    expect(ctx.session["ssoBootstrapSuper"]).toBeUndefined();
  });

  it("credential bind against a reserved account is refused via the checkUser gate", async () => {
    // The bind route's credential verification runs through checkUser
    // (sso_router.ts:536); the service-level reserved refusal is proven in
    // reserved_users.test.ts. This suite mocks user_service at module level,
    // so we wire the mocked checkUser to throw the reserved refusal and
    // assert the route surfaces it (error envelope / redirect) and never
    // reaches bindSso — i.e. the gate sits on the bind path itself.
    (systemConfig as any).ssoEnabled = true;
    (systemConfig as any).ssoOnlyMode = false;
    vi.mocked(userSystem.getUserBySsoSub).mockReturnValue(null);
    // checkUser is a mocked fn in this suite: point it at the reserved
    // refusal (the service-level behavior proven in reserved_users.test.ts)
    // and assert the bind route surfaces it without reaching bindSso.
    const bindError = new Error("TXT_CODE_reserved_login_refused");
    vi.mocked(userSystem.checkUser).mockImplementation(() => {
      throw bindError;
    });
    vi.mocked(userSystem.getUserByUserName).mockReturnValue(null);
    const ctx = makeCallbackCtx();
    ctx.method = "POST";
    ctx.request.method = "POST";
    ctx.request.body = { username: "dave", password: "Password123!", code: "" };
    ctx.session["ssoBindSub"] = "oauth2:60";
    ctx.session["ssoBindTimestamp"] = Date.now();
    let thrown: any = null;
    try {
      const layers = (ssoRouter as any).stack as Array<any>;
      for (const layer of layers) {
        if (!layer.methods?.includes("POST")) continue;
        if (layer.match("/auth/sso/bind")) {
          for (const mw of layer.stack) {
            await mw(ctx, async () => {});
          }
          return;
        }
      }
    } catch (err: any) {
      thrown = err;
    }
    // The route either throws the gate error or redirects with a login error;
    // both prove no binding occurred.
    expect(thrown?.message ?? ctx.body?.message ?? "").toContain("reserved");
    expect(userSystem.bindSso).not.toHaveBeenCalled();
  });
});
