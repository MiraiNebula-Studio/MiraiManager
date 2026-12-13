import type Koa from "koa";
import { describe, expect, it, vi } from "vitest";

const systemConfigState: any = { ssoEnabled: false, ssoOnlyMode: false };
vi.mock("../setting", () => ({ systemConfig: systemConfigState }));
vi.mock("../service/log", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  fileLogger: { info: vi.fn() }
}));
vi.mock("../service/passport_service", () => ({
  default: {},
  getLoginIp: vi.fn(() => "127.0.0.1"),
  checkBanIp: vi.fn(() => true)
}));
vi.mock("../service/permission_service", () => ({
  isSuperAdmin: vi.fn(() => false),
  coversPoints: vi.fn(() => false),
  hasAccess: vi.fn(() => true),
  mayGrantPoints: vi.fn(() => true)
}));
vi.mock("../service/user_service", () => ({ default: { objects: new Map() } }));
vi.mock("../service/operation_logger", () => ({
  default: { log: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({}))
}));

const loginSuccess = vi.hoisted(() => vi.fn(() => "ok"));
vi.mock("../service/passport_service", async (orig) => ({
  ...(await orig<any>()),
  loginSuccess
}));

describe("GET /api/auth/sso/config — disabled SSO must not answer null", () => {
  it("returns { enabled: false } when SSO is disabled (null body maps to 500)", async () => {
    systemConfigState.ssoEnabled = false;
    const ssoRouter = (await import("../routers/sso_router")).default;
    const ctx = {
      status: 200,
      body: undefined,
      session: {},
      query: {},
      url: "/auth/sso/config",
      header: {},
      request: { header: {} },
      method: "GET",
      query: {},
      url: "/auth/sso/config",
      path: "/config"
    } as unknown as Koa.ParameterizedContext;
    const layers = (ssoRouter as any).stack as Array<any>;
    let routed = false;
    for (const layer of layers) {
      if (!layer.methods?.includes("GET")) continue;
      if (layer.match("/auth/sso/config")) {
        routed = true;
        for (const mw of layer.stack) await mw(ctx, async () => {});
        break;
      }
    }
    expect(routed).toBe(true);
    expect(ctx.body).toEqual({ enabled: false });
  });

  it("returns the full config object when SSO is enabled", async () => {
    Object.assign(systemConfigState, {
      ssoEnabled: true,
      ssoOnlyMode: true,
      ssoAutoRedirect: true,
      ssoProviderName: "MiraiAccount",
      ssoIconUrl: "https://example.com/icon.png"
    });
    const ssoRouter = (await import("../routers/sso_router")).default;
    const ctx = {
      status: 200,
      body: undefined,
      session: {},
      header: {},
      request: { header: {} },
      method: "GET",
      query: {},
      url: "/auth/sso/config",
      path: "/config"
    } as unknown as Koa.ParameterizedContext;
    const layers = (ssoRouter as any).stack as Array<any>;
    for (const layer of layers) {
      if (!layer.methods?.includes("GET")) continue;
      if (layer.match("/auth/sso/config")) {
        for (const mw of layer.stack) await mw(ctx, async () => {});
        break;
      }
    }
    expect(ctx.body).toEqual({
      enabled: true,
      onlyMode: true,
      autoRedirect: true,
      providerName: "MiraiAccount",
      iconUrl: "https://example.com/icon.png"
    });
  });
});
