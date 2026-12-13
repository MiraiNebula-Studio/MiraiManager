import type Koa from "koa";
import { describe, expect, it, vi, beforeEach } from "vitest";

// The SSO issuer and the enabled flag are pinned server-side: MiraiAccount is
// the only provider, its discovery URL is a build-time constant, and neither
// value is configurable through the settings API. Incoming ssoIssuer /
// ssoEnabled values in the PUT payload must be ignored.

const systemConfigState: any = vi.hoisted(() => ({
  ssoEnabled: true,
  ssoIssuer: "https://account.mirainebula.top",
  ssoClientId: "cid",
  ssoClientSecret: "sec",
  ssoType: "oidc"
}));
vi.mock("../setting", () => ({ systemConfig: systemConfigState, saveSystemConfig: vi.fn(async () => undefined) }));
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
  isSuperAdmin: vi.fn(() => true),
  coversPoints: vi.fn(() => true),
  hasAccess: vi.fn(() => true),
  mayGrantPoints: vi.fn(() => true)
}));
vi.mock("../service/user_service", () => ({
  default: {
    objects: new Map([["u1", { uuid: "u1", permission: 10 }]]),
    unbindAllSso: vi.fn(async () => 0)
  }
}));
vi.mock("../service/operation_logger", () => ({
  default: { log: vi.fn() },
  operationLogger: { log: vi.fn(), runRetention: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({}))
}));
vi.mock("../service/remote_service", () => ({ default: {} }));
vi.mock("../service/frontend_layout", () => ({
  getFrontendLayoutConfig: vi.fn(() => ({})),
  resetFrontendLayoutConfig: vi.fn(),
  setFrontendLayoutConfig: vi.fn()
}));
vi.mock("../middleware/limit", () => ({ speedLimit: () => async (_c: any, n: any) => await n() }));
vi.mock("../middleware/permission", () => ({
  default: () => async (_c: any, n: any) => await n()
}));

const verifyIssuer = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../service/sso_service", () => ({
  MIRAI_ACCOUNT_ISSUER: "https://account.mirainebula.top",
  verifyIssuer
}));

import settingsRouter from "../routers/settings_router";
import { systemConfig } from "../setting";

async function runPut(payload: Record<string, any>): Promise<Koa.ParameterizedContext> {
  const ctx = {
    status: 200,
    body: undefined as any,
    request: { body: payload },
    header: {},
    session: {},
    method: "PUT",
    url: "/overview/setting",
    path: "/setting"
  } as unknown as Koa.ParameterizedContext;
  const layers = (settingsRouter as any).stack as Array<any>;
  let routed = false;
  for (const layer of layers) {
    if (!layer.methods?.includes("PUT")) continue;
    if (layer.match("/overview/setting")) {
      routed = true;
      for (const mw of layer.stack) await mw(ctx, async () => {});
      break;
    }
  }
  expect(routed).toBe(true);
  return ctx;
}

describe("PUT /overview/setting — pinned SSO identity", () => {
  beforeEach(() => {
    verifyIssuer.mockClear();
    systemConfigState.ssoEnabled = true;
    systemConfigState.ssoIssuer = "https://account.mirainebula.top";
    systemConfigState.ssoClientId = "cid";
    systemConfigState.ssoClientSecret = "sec";
  });

  it("ignores a tampered ssoIssuer and stores the pinned MiraiAccount URL", async () => {
    await runPut({ ssoIssuer: "https://evil.example.com" });
    expect(systemConfig.ssoIssuer).toBe("https://account.mirainebula.top");
    // Same pinned issuer → no credential-change verification round trip.
    expect(verifyIssuer).not.toHaveBeenCalled();
  });

  it("ignores ssoEnabled=false: SSO stays permanently on", async () => {
    await runPut({ ssoEnabled: false });
    expect(systemConfig.ssoEnabled).toBe(true);
  });

  it("still verifies rotated credentials against the pinned issuer", async () => {
    await runPut({ ssoClientId: "cid2", ssoClientSecret: "sec2" });
    expect(systemConfig.ssoClientId).toBe("cid2");
    expect(systemConfig.ssoClientSecret).toBe("sec2");
    expect(systemConfig.ssoIssuer).toBe("https://account.mirainebula.top");
    expect(verifyIssuer).toHaveBeenCalledTimes(1);
    expect(verifyIssuer).toHaveBeenCalledWith(
      "https://account.mirainebula.top",
      "cid2",
      "sec2"
    );
  });
});
