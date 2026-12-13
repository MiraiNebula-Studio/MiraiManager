import { beforeEach, describe, expect, it, vi } from "vitest";
import type Koa from "koa";

// The install-time bootstrap endpoint is the only writer of the OOBE SSO
// credentials. It MUST persist them immediately: without a save the values
// live in process memory only and the next panel restart silently drops them
// (regression: the authorize flow then fails with "SSO configuration is
// incomplete" although bootstrap had "saved" them).
const systemConfigState: any = {};
const saveSystemConfigImpl = vi.hoisted(() => vi.fn());
vi.mock("../setting", () => ({
  systemConfig: systemConfigState,
  saveSystemConfig: saveSystemConfigImpl
}));
vi.mock("../service/log", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  fileLogger: { info: vi.fn() }
}));
vi.mock("../service/sso_service", () => ({
  MIRAI_ACCOUNT_ISSUER: "https://account.mirainebula.top",
  verifyIssuer: vi.fn(async () => undefined)
}));
vi.mock("../service/user_service", () => ({
  default: { objects: new Map() },
  TwoFactorError: class TwoFactorError extends Error {}
}));
vi.mock("../service/permission_service", () => ({
  isSuperAdmin: vi.fn(() => false),
  hasAccess: vi.fn(() => true)
}));
vi.mock("../service/operation_logger", () => ({
  default: { log: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({})),
  operationLogger: { info: vi.fn(), warning: vi.fn() }
}));

async function driveBootstrap(clientId: string, clientSecret: string) {
  const router = (await import("../routers/sso_router")).default;
  const ctx = {
    status: 200,
    body: undefined,
    session: { save: () => undefined },
    query: {},
    url: "/auth/sso/bootstrap-install",
    path: "/auth/sso/bootstrap-install",
    method: "POST",
    ip: "127.0.0.1",
    header: {},
    request: { header: {}, body: { clientId, clientSecret } }
  } as unknown as Koa.ParameterizedContext;
  const layers = (router as any).stack as Array<any>;
  let routed = false;
  for (const layer of layers) {
    if (!layer.methods?.includes("POST")) continue;
    if (layer.match("/auth/sso/bootstrap-install")) {
      routed = true;
      for (const mw of layer.stack) await mw(ctx, async () => {});
      break;
    }
  }
  return { routed, ctx };
}

describe("POST /auth/sso/bootstrap-install — credentials are persisted", () => {
  beforeEach(() => {
    saveSystemConfigImpl.mockClear();
    systemConfigState.ssoEnabled = false;
    systemConfigState.ssoClientId = "";
    systemConfigState.ssoClientSecret = "";
  });

  it("saves the config after writing the credentials", async () => {
    const { routed, ctx } = await driveBootstrap("client-3", "secret-xyz");
    expect(routed).toBe(true);
    expect(ctx.body).toBe(true);
    expect(systemConfigState.ssoClientId).toBe("client-3");
    expect(systemConfigState.ssoClientSecret).toBe("secret-xyz");
    expect(systemConfigState.ssoIssuer).toBe("https://account.mirainebula.top");
    expect(systemConfigState.ssoEnabled).toBe(true);
    expect(saveSystemConfigImpl).toHaveBeenCalledTimes(1);
    expect(saveSystemConfigImpl).toHaveBeenCalledWith(systemConfigState);
  });

  it("marks the session for the bootstrap authorize flow", async () => {
    const { ctx } = await driveBootstrap("client-3", "secret-xyz");
    expect(typeof (ctx.session as any)["ssoBootstrapSuper"]).toBe("number");
  });
});
