import Router from "@koa/router";
import axios from "axios";
import Koa from "koa";
import SystemConfig from "../entity/setting";
import { ROLE } from "../entity/user";
import { $t } from "../i18n";
import permission from "../middleware/permission";
import validator from "../middleware/validator";
import { logger } from "../service/log";
import { operationLogger } from "../service/operation_logger";
import { check, checkBanIp, getUserFromCtx, login, logout } from "../service/passport_service";
import { isSuperAdmin } from "../service/permission_service";
import userSystem, { TwoFactorError } from "../service/user_service";
import { systemConfig } from "../setting";

const router = new Router({ prefix: "/auth" });

// [Public Permission]
// login route
router.post(
  "/login",
  permission({ token: false, level: null }),
  validator({ body: { username: String, password: String } }),
  async (ctx: Koa.ParameterizedContext) => {
    if (systemConfig?.ssoEnabled && systemConfig?.ssoOnlyMode) {
      // Rescue window: onlyMode hard-disables password login for every
      // account, but if the IdP is unreachable (outage, misconfigured
      // callback, dead network) the panel would be locked out entirely.
      // The single super administrator keeps a credential rescue path — the
      // same account the credential-login policy already trusts. Verified
      // through the shared login() gate, which only accepts the super
      // administrator anyway; a wrong guess here looks exactly like a
      // wrong password (no enumeration signal).
      const rescueName = String(ctx.request.body.username);
      const rescueTarget = userSystem.getUserByUserName(rescueName);
      if (rescueTarget && isSuperAdmin(rescueTarget)) {
        // fall through to the normal credential flow below
      } else {
        ctx.body = new Error($t("TXT_CODE_login_super_only"));
        return;
      }
    }
    const userName = String(ctx.request.body.username);
    const passWord = String(ctx.request.body.password);
    // `String(undefined)` would be the literal "undefined" (truthy) and defeat
    // the NEED_2FA branch below for clients that omit the field (e.g.
    // SsoBindLogin sends `code: undefined`). Normalize absent/empty to "".
    const code = ctx.request.body.code ? String(ctx.request.body.code) : "";
    if (!checkBanIp(ctx)) throw new Error($t("TXT_CODE_router.login.ban"));
    if (check(ctx)) return (ctx.body = "Logined");
    try {
      ctx.body = login(ctx, userName, passWord, code);
      operationLogger.info("user_login", {
        operator_ip: ctx.ip,
        operator_name: userName,
        login_result: true
      });
    } catch (error: any) {
      if (error instanceof TwoFactorError && !code) {
        ctx.body = "NEED_2FA";
        return;
      }
      // A super administrator whose account carries no password hash (e.g.
      // the throwaway hash was cleared, or the account predates the
      // credential policy) must set one before rescue login can complete.
      // Surface a marker the login card can turn into a set-password form.
      if (error?.message === "NEED_SET_PASSWORD" && isSuperAdmin(userSystem.getUserByUserName(userName) ?? null)) {
        ctx.body = "NEED_SET_PASSWORD";
        return;
      }
      ctx.body = error;
      operationLogger.warning("user_login", {
        operator_ip: ctx.ip,
        operator_name: userName,
        login_result: false
      });
    }
  }
);

// [Public Permission]
// exit route
router.get(
  "/logout",
  permission({ token: false, level: null, speedLimit: false }),
  async (ctx: Koa.ParameterizedContext) => {
    logout(ctx);
    ctx.body = true;
  }
);

// [Public Permission]
// Display the text of the login interface
router.all(
  "/login_info",
  permission({ token: false, level: null, speedLimit: false }),
  async (ctx: Koa.ParameterizedContext) => {
    ctx.body = {
      loginInfo: systemConfig?.loginInfo
    };
  }
);

// [Public Permission]
// Get the state information that the panel can expose
router.all(
  "/status",
  permission({ token: false, level: null, speedLimit: false }),
  async (ctx: Koa.ParameterizedContext) => {
    let isInstall = true;
    if (userSystem.objects.size === 0) {
      isInstall = false;
    }

    const settings: Partial<SystemConfig> = {
      // Deprecated redeem/business platform: always report disabled so any
      // stale frontend logic sees the feature as off.
      businessMode: false,
      businessId: "",
      // Optional feature toggles drive frontend menu visibility.
      featureToggle: systemConfig?.featureToggle
    };
    const user = getUserFromCtx(ctx);
    if (user && user.permission >= ROLE.USER) {
      settings.canFileManager = systemConfig?.canFileManager || false;
      settings.allowUsePreset = systemConfig?.allowUsePreset || false;
      settings.allowChangeCmd = systemConfig?.allowChangeCmd || false;
      settings.ssoEnabled = systemConfig?.ssoEnabled || false;
    }

    ctx.body = {
      isInstall,
      language: systemConfig?.language || null,
      settings
    };
  }
);

// [Public Permission]
// Install the panel, only available when the number of user entities is 0
router.all(
  "/install",
  permission({ token: false, level: null }),
  validator({ body: { username: String, password: String } }),
  async (ctx: Koa.ParameterizedContext) => {
    const userName = String(ctx.request.body.username);
    const passWord = String(ctx.request.body.password);
    if (userSystem.objects.size === 0) {
      if (!userSystem.validatePassword(passWord))
        throw new Error($t("TXT_CODE_router.user.passwordCheck"));
      logger.info($t("TXT_CODE_router.login.init", { userName }));
      // The local first-run install creates the credential super
      // administrator (level 100): the only account allowed to sign in with
      // a password under the team account policy. The MiraiAccount
      // bootstrap tab creates the "*" holder instead.
      await userSystem.create({
        userName,
        passWord,
        permission: 100
      });
      operationLogger.log("user_create", {
        operator_ip: ctx.ip,
        operator_name: userName,
        target_user_name: userName
      });
      login(ctx, userName, passWord);
      return (ctx.body = true);
    }
    throw new Error($t("TXT_CODE_router.user.installed"));
  }
);

router.all(
  "/proxy",
  validator({ query: { target: String } }),
  permission({ level: ROLE.ADMIN }),
  async (ctx) => {
    try {
      const response = await axios.request({
        method: (ctx.query.method as string) || ctx.method,
        url: String(ctx.query.target)
      });
      if (response.status !== 200) throw new Error("Response code != 200");
      ctx.body = response.data;
    } catch (err) {
      ctx.body = err;
    }
  }
);

export default router;
