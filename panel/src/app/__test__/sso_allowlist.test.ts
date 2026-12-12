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
    getUserByUserName: vi.fn(() => null)
  }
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
    session: {
      save: vi.fn(),
      ssoState: "st",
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
    (systemConfig as any).ssoType = "oauth2";
    (systemConfig as any).ssoAllowlist = [
      { userName: "alice", permission: 5, permissionPoints: ["instance:operate"], nodes: ["d1"] }
    ];
    ssoMocks.handleOAuth2Callback.mockResolvedValue({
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
    (systemConfig as any).ssoType = "oauth2";
    (systemConfig as any).ssoAllowlist = [{ userName: "alice", permission: 1 }];
    ssoMocks.handleOAuth2Callback.mockResolvedValue({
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
    (systemConfig as any).ssoType = "oauth2";
    (systemConfig as any).ssoAllowlist = [];
    ssoMocks.handleOAuth2Callback.mockResolvedValue({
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
    (systemConfig as any).ssoType = "oauth2";
    (systemConfig as any).ssoAllowlist = [{ userName: "alice", permission: 1 }];
    vi.mocked(userSystem.existUserName).mockReturnValue(true);
    ssoMocks.handleOAuth2Callback.mockResolvedValue({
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
