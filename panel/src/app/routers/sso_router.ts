import Router from "@koa/router";
import crypto from "crypto";
import Koa from "koa";
import { PERMISSION_SUPER } from "mcsmanager-common";
import { ROLE } from "../entity/user";
import { $t } from "../i18n";
import permission from "../middleware/permission";
import validator from "../middleware/validator";
import { logger } from "../service/log";
import { getOperationLoggerOperator, operationLogger } from "../service/operation_logger";
import { checkBanIp, getUserFromCtx, loginSuccess } from "../service/passport_service";
import { isSuperAdmin } from "../service/permission_service";
import {
  buildAuthorizationUrl,
  generateCodeVerifier,
  generateNonce,
  generateState,
  getCallbackUrl,
  getPublicSsoConfig,
  handleOAuth2Callback,
  handleOIDCCallback
} from "../service/sso_service";
import userSystem, { TwoFactorError } from "../service/user_service";
import { systemConfig } from "../setting";

const router = new Router({ prefix: "/auth/sso" });

const SSO_BIND_SESSION_TTL = 10 * 60 * 1000;

// Redirect to a frontend page. The frontend uses hash routing, so the path looks
// like /#/login. When the panel is served under a `prefix` (e.g. /mcsm/), the
// prefix must be prepended; otherwise the browser resolves the absolute path
// against the site root and lands on a different service instead of the panel UI.
function redirectToFrontend(ctx: Koa.ParameterizedContext, hashPath: string): void {
  const prefix = (systemConfig?.prefix || "").replace(/\/+$/, "");
  ctx.redirect(`${prefix}/${hashPath.replace(/^\/+/, "")}`);
}

function hasPendingSsoBind(ctx: Koa.ParameterizedContext): boolean {
  const ssoSub = ctx.session?.["ssoBindSub"];
  const ssoBindTimestamp = ctx.session?.["ssoBindTimestamp"];
  if (!ssoSub || !ssoBindTimestamp) return false;
  if (Date.now() - ssoBindTimestamp > SSO_BIND_SESSION_TTL) return false;
  return !userSystem.getUserBySsoSub(ssoSub);
}

function hasAnySuperAdmin(): boolean {
  for (const [, user] of userSystem.objects) {
    if (isSuperAdmin(user) || Number(user.permission) >= 100) return true;
  }
  return false;
}

// ─── Super-administrator bootstrap (design D6) ───

/**
 * Install-time variant: when the panel has NO users yet, this public endpoint
 * accepts the MiraiAccount OAuth2 client credentials, enables SSO, verifies
 * the issuer, and immediately redirects to the authorize flow. The created
 * account becomes the super administrator via the normal bootstrap callback.
 * Once any user exists, the endpoint is closed (use the settings UI).
 */
router.post(
  "/bootstrap-install",
  permission({ token: false, level: null, speedLimit: false }),
  validator({ body: { clientId: String, clientSecret: String } }),
  async (ctx: Koa.ParameterizedContext) => {
    if (userSystem.objects.size > 0) {
      ctx.status = 403;
      ctx.body = $t("TXT_CODE_super_admin_protected");
      return;
    }
    const { verifyIssuer } = await import("../service/sso_service");
    const clientId = String(ctx.request.body.clientId).trim();
    const clientSecret = String(ctx.request.body.clientSecret).trim();
    if (!clientId || !clientSecret) {
      throw new Error($t("TXT_CODE_sso_bootstrap_needs_config"));
    }
    // MiraiAccount is an OIDC provider: discovery must succeed before we
    // enable SSO, mirroring the settings-flow validation.
    const issuer = "https://account.mirainebula.top";
    await verifyIssuer(issuer, clientId, clientSecret);

    if (!systemConfig) throw new Error("System config not initialized");
    systemConfig.ssoType = "oidc";
    systemConfig.ssoIssuer = issuer;
    systemConfig.ssoClientId = clientId;
    systemConfig.ssoClientSecret = clientSecret;
    systemConfig.ssoEnabled = true;

    logger.info("[SSO] Install-time bootstrap credentials saved; enabling SSO.");

    // Mark the session so the next /authorize provisions the super admin.
    // We return JSON (not a 302): an XHR follow of a cross-origin authorize
    // redirect would trip CORS in dev. The frontend navigates itself.
    ctx.session!["ssoBootstrapSuper"] = Date.now();
    ctx.session!.save();
    ctx.body = true;
  }
);

// [Bootstrap] Mark the next authorize redirect as a super-admin bootstrap.
// Fresh install (no "*" holder): public. Replacement/re-bind: the caller must
// already be an authenticated super administrator.
router.get(
  "/bootstrap",
  permission({ token: false, level: null, speedLimit: false }),
  async (ctx: Koa.ParameterizedContext) => {
    if (!systemConfig?.ssoEnabled) {
      ctx.status = 400;
      ctx.body = $t("TXT_CODE_sso_bootstrap_needs_config");
      return;
    }
    if (hasAnySuperAdmin() && !isSuperAdmin(getUserFromCtx(ctx))) {
      ctx.status = 403;
      ctx.body = $t("TXT_CODE_super_admin_protected");
      return;
    }
    ctx.session!["ssoBootstrapSuper"] = Date.now();
    ctx.session!.save();
    ctx.redirect("/api/auth/sso/authorize");
  }
);

// [Public] Return SSO configuration (no secrets). When SSO is disabled the
// response is an explicit disabled object rather than null: the response
// protocol middleware maps a null body to HTTP 500 ("processing failed"),
// and the login card polls this endpoint on every visit, so a plain
// disabled state must not look like a server error.
router.get(
  "/config",
  permission({ token: false, level: null, speedLimit: false }),
  async (ctx: Koa.ParameterizedContext) => {
    const config = getPublicSsoConfig();
    ctx.body = config ?? { enabled: false };
  }
);

// [Public] Initiate SSO authorization - redirects to IdP
router.get(
  "/authorize",
  permission({ token: false, level: null }),
  async (ctx: Koa.ParameterizedContext) => {
    if (!systemConfig?.ssoEnabled) {
      ctx.status = 403;
      ctx.body = "SSO is not enabled";
      return;
    }

    if (!checkBanIp(ctx)) {
      ctx.status = 403;
      ctx.body = $t("TXT_CODE_router.login.ban");
      return;
    }

    try {
      const state = generateState();
      const nonce = generateNonce();
      const codeVerifier = generateCodeVerifier();
      // Resolve the redirect_uri ONCE, from trusted config only, and persist it
      // in the session. The callback stage reuses this exact value for the token
      // exchange so the two stages can never disagree.
      const callbackUrl = getCallbackUrl(ctx);

      if (!ctx.session) throw new Error("Session is null");
      ctx.session["ssoState"] = state;
      ctx.session["ssoNonce"] = nonce;
      ctx.session["ssoCodeVerifier"] = codeVerifier;
      ctx.session["ssoTimestamp"] = Date.now();
      ctx.session["ssoRedirectUri"] = callbackUrl;
      ctx.session.save();

      const url = await buildAuthorizationUrl(state, nonce, codeVerifier, callbackUrl);
      ctx.redirect(url);
    } catch (err: any) {
      const oauthDesc = err.error_description || err.message || "Authorization redirect failed";
      logger.error("[SSO] Authorization redirect failed: " + oauthDesc);
      const params = new URLSearchParams({
        sso_error: err.error || "sso_init_failed",
        sso_error_desc: oauthDesc
      });
      redirectToFrontend(ctx, `#/login?${params.toString()}`);
    }
  }
);

// [Public] SSO callback from IdP
router.get(
  "/callback",
  permission({ token: false, level: null }),
  async (ctx: Koa.ParameterizedContext) => {
    if (!systemConfig?.ssoEnabled) {
      ctx.status = 403;
      ctx.body = "SSO is not enabled";
      return;
    }

    if (!ctx.session) {
      redirectToFrontend(ctx, "#/login?sso_error=session_expired");
      return;
    }

    const expectedState = ctx.session["ssoState"];
    const expectedNonce = ctx.session["ssoNonce"];
    const codeVerifier = ctx.session["ssoCodeVerifier"];
    const ssoTimestamp = ctx.session["ssoTimestamp"];
    // The redirect_uri pinned by /authorize. Reusing it (instead of deriving a
    // fresh one from this request's headers) prevents an attacker from pointing
    // the token exchange at a different origin between the two stages.
    const ssoRedirectUri = ctx.session["ssoRedirectUri"];

    // Clean up session SSO data immediately
    delete ctx.session["ssoState"];
    delete ctx.session["ssoNonce"];
    delete ctx.session["ssoCodeVerifier"];
    delete ctx.session["ssoTimestamp"];
    delete ctx.session["ssoRedirectUri"];
    ctx.session.save();

    const isOAuth2 = systemConfig?.ssoType === "oauth2";
    if (!expectedState || !codeVerifier || !ssoRedirectUri || (!isOAuth2 && !expectedNonce)) {
      redirectToFrontend(ctx, "#/login?sso_error=invalid_sso_session");
      return;
    }

    // Reject if the SSO flow took longer than 10 minutes
    if (!ssoTimestamp || Date.now() - ssoTimestamp > 10 * 60 * 1000) {
      redirectToFrontend(ctx, "#/login?sso_error=sso_session_expired");
      return;
    }

    const callbackUrl = new URL(ctx.href);

    // Check if the IdP returned an error directly (e.g. user denied consent)
    const idpError = callbackUrl.searchParams.get("error");
    if (idpError) {
      const idpDesc = callbackUrl.searchParams.get("error_description") || "";
      logger.error(`[SSO] IdP returned error: ${idpError} - ${idpDesc}`);
      const params = new URLSearchParams({ sso_error: idpError });
      if (idpDesc) params.set("sso_error_desc", idpDesc);
      redirectToFrontend(ctx, `#/login?${params.toString()}`);
      return;
    }

    try {
      let sub: string;

      if (isOAuth2) {
        const code = callbackUrl.searchParams.get("code");
        if (!code) throw new Error("OAuth 2.0 callback missing code parameter");
        const stateParam = callbackUrl.searchParams.get("state");
        if (stateParam !== expectedState) throw new Error("OAuth 2.0 state mismatch");
        const r = await handleOAuth2Callback(code, codeVerifier, ssoRedirectUri);
        var ssoClaims = r.claims;
        ({ sub } = r);
      } else {
        // Rebuild the callback URL from the session-pinned redirect_uri (trusted)
        // plus THIS request's query string (code/state), matching the exact
        // redirect_uri the IdP saw during /authorize.
        const reconstructedUrl = new URL(ssoRedirectUri);
        reconstructedUrl.search = callbackUrl.search;
        const r = await handleOIDCCallback(
          reconstructedUrl,
          expectedState,
          expectedNonce,
          codeVerifier
        );
        var ssoClaims = r.claims;
        ({ sub } = r);
      }

      logger.info(`[SSO] Callback received for sub: ${sub}`);

      // Super-administrator bootstrap branch (design D6): when the callback
      // was initiated via /bootstrap, provision a "*" holder from this
      // subject instead of the normal bind flow.
      const bootstrapTs = ctx.session!["ssoBootstrapSuper"];
      if (bootstrapTs) {
        delete ctx.session!["ssoBootstrapSuper"];
        ctx.session!.save();
        if (Date.now() - bootstrapTs > 10 * 60 * 1000) {
          redirectToFrontend(ctx, "#/login?sso_error=sso_session_expired");
          return;
        }
        if (hasAnySuperAdmin() && !isSuperAdmin(getUserFromCtx(ctx))) {
          logger.warn("[SSO] Bootstrap callback refused: super admin exists and caller is not one");
          redirectToFrontend(ctx, "#/login?sso_error=bootstrap_refused");
          return;
        }
        const claims = ssoClaims ?? {};
        const userName = String(claims.preferred_username || claims.name || "").trim();
        if (!userName || !userSystem.validateUserName(userName)) {
          redirectToFrontend(ctx, "#/login?sso_error=bootstrap_no_username");
          return;
        }
        if (userSystem.existUserName(userName)) {
          // Account exists: bind the subject to it and promote to super admin
          // only in the fresh-install case; with an existing super admin the
          // /bootstrap entry gate already required one. A reserved placeholder
          // matching the name is activated instead of blindly binding — this
          // is the intended "my admin account was pre-created" path.
          const target = userSystem.getUserByUserName(userName);
          if (!target) {
            redirectToFrontend(ctx, "#/login?sso_error=bootstrap_refused");
            return;
          }
          if ((target as any).reserved && !(target as any).ssoBound) {
            if (!hasAnySuperAdmin()) {
              await userSystem.edit(target.uuid, {
                permission: ROLE.SUPER_ADMIN,
                permissionPoints: [PERMISSION_SUPER]
              });
            }
            await userSystem.activateReserved(target.uuid, sub);
            loginSuccess(ctx, target.userName);
            operationLogger.info("user_login", {
              operator_ip: ctx.ip,
              operator_name: target.userName,
              login_result: true,
              login_method: "sso_reserved_activation"
            });
            redirectToFrontend(ctx, "#/sso/callback");
            return;
          }
          if (!hasAnySuperAdmin()) {
            await userSystem.edit(target.uuid, {
              permission: ROLE.SUPER_ADMIN,
              permissionPoints: [PERMISSION_SUPER]
            });
          }
          await userSystem.bindSso(target.uuid, sub);
          loginSuccess(ctx, target.userName);
          operationLogger.info("user_login", {
            operator_ip: ctx.ip,
            operator_name: target.userName,
            login_result: true,
            login_method: "sso_bootstrap"
          });
          redirectToFrontend(ctx, "#/sso/callback");
          return;
        }
        // Fresh account: create the super administrator. Bootstrap is its own
        // authority (no allowlist requirement); the throwaway password is
        // unpredictable (crypto random) and never used — login is SSO-bound.
        const throwaway = crypto.randomBytes(18).toString("base64url") + "!aA1";
        const created = await userSystem.create({
          userName,
          passWord: throwaway,
          permission: ROLE.SUPER_ADMIN,
          permissionPoints: [PERMISSION_SUPER]
        } as any);
        await userSystem.bindSso(created.uuid, sub);
        logger.info(`[SSO] Bootstrap created super admin ${userName} (${created.uuid})`);
        operationLogger.info("user_login", {
          operator_ip: ctx.ip,
          operator_name: userName,
          login_result: true,
          login_method: "sso_bootstrap"
        });
        loginSuccess(ctx, userName);
        // OOBE: the fresh super administrator must set a real password right
        // here — the install wizard's MiraiAccount tab ends in this callback,
        // and the credential policy leaves the super administrator as the
        // only password holder. Route the callback back into the install
        // wizard's final step instead of the generic SSO landing.
        if (userSystem.objects.size === 1) {
          redirectToFrontend(ctx, "#/install?sso_password_setup=1");
        } else {
          redirectToFrontend(ctx, "#/sso/callback");
        }
        return;
      }

      // Check if user is already bound
      const existingUser = userSystem.getUserBySsoSub(sub);
      if (existingUser) {
        loginSuccess(ctx, existingUser.userName);
        operationLogger.info("user_login", {
          operator_ip: ctx.ip,
          operator_name: existingUser.userName,
          login_result: true,
          login_method: "sso"
        });
        redirectToFrontend(ctx, "#/sso/callback");
        return;
      }

      // Not bound yet — reserved-placeholder activation runs before the
      // allowlist gate so it works with or without entries: a name held by
      // an unbound reserved account activates that account instead of
      // creating a second one. An allowlist entry (if any) supplies the
      // permission preset via edit(); without one the reserved-time
      // permission stands.
      const allowlist = systemConfig?.ssoAllowlist ?? [];
      const preClaims = ssoClaims ?? {};
      const preName = String(preClaims.preferred_username || preClaims.name || "").trim();
      const preReserved =
        preName &&
        userSystem.validateUserName(preName) &&
        userSystem.existUserName(preName)
          ? userSystem.getUserByUserName(preName)
          : undefined;
      if (preReserved && (preReserved as any).reserved && !(preReserved as any).ssoBound) {
        const preEntry = allowlist.find((e) => e.userName === preReserved.userName);
        if (preEntry) {
          await userSystem.edit(preReserved.uuid, {
            permission: preEntry.permission,
            permissionPoints: preEntry.permissionPoints,
            instances: preEntry.instances,
            allowedNodes: preEntry.nodes
          } as any);
        }
        await userSystem.activateReserved(preReserved.uuid, sub);
        logger.info(
          `[SSO] Reserved account activated ${preReserved.userName} (${preReserved.uuid})`
        );
        operationLogger.info("user_login", {
          operator_ip: ctx.ip,
          operator_name: preReserved.userName,
          login_result: true,
          login_method: "sso_reserved_activation"
        });
        loginSuccess(ctx, preReserved.userName);
        redirectToFrontend(ctx, "#/sso/callback");
        return;
      }
      if (allowlist.length > 0) {
        const claims = ssoClaims ?? {};
        const candidateName = String(claims.preferred_username || claims.name || "").trim();
        const entry =
          candidateName && userSystem.validateUserName(candidateName)
            ? allowlist.find((e) => e.userName === candidateName)
            : undefined;
        // Reserved placeholders never reach this branch: the pre-allowlist
        // activation above handles any unbound reserved name (with or
        // without an entry). What remains is plain provisioning.
        if (entry && !userSystem.existUserName(entry.userName)) {
          const created = await userSystem.create({
            userName: entry.userName,
            passWord: crypto.randomBytes(18).toString("base64url") + "!aA1",
            permission: entry.permission,
            permissionPoints: entry.permissionPoints,
            instances: entry.instances,
            allowedNodes: entry.nodes
          } as any);
          await userSystem.bindSso(created.uuid, sub);
          logger.info(`[SSO] Allowlist provisioned ${entry.userName} (${created.uuid})`);
          operationLogger.info("user_login", {
            operator_ip: ctx.ip,
            operator_name: entry.userName,
            login_result: true,
            login_method: "sso_allowlist"
          });
          loginSuccess(ctx, entry.userName);
          redirectToFrontend(ctx, "#/sso/callback");
          return;
        }
        if (!entry && candidateName) {
          // Unlisted username: refuse provisioning explicitly, do not even
          // enter the bind flow (team panel — bind requires an existing
          // allowlist name).
          logger.warn(`[SSO] Subject username "${candidateName}" is not allowlisted`);
          redirectToFrontend(ctx, "#/login?sso_error=sso_not_allowlisted");
          return;
        }
      }

      ctx.session!["ssoBindSub"] = sub;
      ctx.session!["ssoBindTimestamp"] = Date.now();
      ctx.session!.save();

      redirectToFrontend(ctx, "#/sso/bind");
    } catch (err: any) {
      const oauthError = err.error || "";
      const oauthDesc = err.error_description || "";
      const errDetail = oauthDesc || oauthError || err.message || "Unknown error";
      logger.error(`[SSO] Callback processing failed: ${oauthError || err.message} - ${oauthDesc}`);
      const params = new URLSearchParams({
        sso_error: oauthError || "sso_auth_failed",
        sso_error_desc: errDetail
      });
      redirectToFrontend(ctx, `#/login?${params.toString()}`);
    }
  }
);

router.get(
  "/bind-status",
  permission({ token: false, level: null, speedLimit: false }),
  async (ctx: Koa.ParameterizedContext) => {
    ctx.body = { pending: Boolean(systemConfig?.ssoEnabled) && hasPendingSsoBind(ctx) };
  }
);

// [Public] Bind SSO to existing MCSManager account
router.post(
  "/bind",
  permission({ token: false, level: null }),
  validator({ body: { username: String, password: String } }),
  async (ctx: Koa.ParameterizedContext) => {
    if (!systemConfig?.ssoEnabled) {
      ctx.status = 403;
      ctx.body = "SSO is not enabled";
      return;
    }

    // SSO-only mode: credential binding is refused along with password login —
    // every account must come through the IdP (allowlist provisioning or an
    // existing binding).
    if (systemConfig?.ssoOnlyMode) {
      ctx.status = 403;
      ctx.body = $t("TXT_CODE_sso_only_bind_refused");
      return;
    }

    if (!checkBanIp(ctx)) throw new Error($t("TXT_CODE_router.login.ban"));

    if (!ctx.session) throw new Error("Session is null");

    const ssoSub = ctx.session["ssoBindSub"];
    const ssoBindTimestamp = ctx.session["ssoBindTimestamp"];

    if (!ssoSub) {
      throw new Error("No pending SSO binding session");
    }

    // Reject if the bind session is older than 10 minutes
    if (!ssoBindTimestamp || Date.now() - ssoBindTimestamp > SSO_BIND_SESSION_TTL) {
      delete ctx.session["ssoBindSub"];
      delete ctx.session["ssoBindTimestamp"];
      ctx.session.save();
      throw new Error("SSO binding session expired");
    }

    // Check if this SSO sub is already bound to another account
    const alreadyBound = userSystem.getUserBySsoSub(ssoSub);
    if (alreadyBound) {
      delete ctx.session["ssoBindSub"];
      delete ctx.session["ssoBindTimestamp"];
      ctx.session.save();
      throw new Error("This SSO account is already bound to another user");
    }

    const userName = String(ctx.request.body.username);
    const passWord = String(ctx.request.body.password);
    const code = String(ctx.request.body.code || "");

    try {
      const totpDrift = systemConfig?.totpDriftToleranceSteps || 0;
      userSystem.checkUser({ userName, passWord }, code || undefined, totpDrift);
    } catch (err) {
      if (err instanceof TwoFactorError && !code) {
        ctx.body = "NEED_2FA";
        return;
      }
      throw err;
    }

    const user = userSystem.getUserByUserName(userName);
    if (!user) throw new Error("User not found");

    if (user.ssoBound && user.ssoSub) {
      throw new Error("This account is already bound to another SSO provider");
    }

    await userSystem.bindSso(user.uuid, ssoSub);

    // Clean up session
    delete ctx.session["ssoBindSub"];
    delete ctx.session["ssoBindTimestamp"];

    const token = loginSuccess(ctx, userName);

    operationLogger.info("user_login", {
      operator_ip: ctx.ip,
      operator_name: userName,
      login_result: true,
      login_method: "sso_bind"
    });

    logger.info(`[SSO] User ${userName} bound to SSO sub: ${ssoSub}`);
    ctx.body = token;
  }
);

// [Logged-in user] Bind SSO to current session account (no password needed)
router.post(
  "/bind-current",
  permission({ level: ROLE.USER }),
  async (ctx: Koa.ParameterizedContext) => {
    if (!systemConfig?.ssoEnabled) {
      ctx.status = 403;
      ctx.body = "SSO is not enabled";
      return;
    }

    if (!ctx.session) throw new Error("Session is null");

    const ssoSub = ctx.session["ssoBindSub"];
    const ssoBindTimestamp = ctx.session["ssoBindTimestamp"];

    if (!ssoSub) {
      throw new Error("No pending SSO binding session");
    }

    if (!ssoBindTimestamp || Date.now() - ssoBindTimestamp > SSO_BIND_SESSION_TTL) {
      delete ctx.session["ssoBindSub"];
      delete ctx.session["ssoBindTimestamp"];
      ctx.session.save();
      throw new Error("SSO binding session expired");
    }

    const alreadyBound = userSystem.getUserBySsoSub(ssoSub);
    if (alreadyBound) {
      delete ctx.session["ssoBindSub"];
      delete ctx.session["ssoBindTimestamp"];
      ctx.session.save();
      throw new Error("This SSO account is already bound to another user");
    }

    const userName = ctx.session["userName"];
    if (!userName) throw new Error("No logged-in user in session");

    const user = userSystem.getUserByUserName(userName);
    if (!user) throw new Error("User not found");

    if (user.ssoBound && user.ssoSub) {
      throw new Error("This account is already bound to another SSO provider");
    }

    await userSystem.bindSso(user.uuid, ssoSub);

    delete ctx.session["ssoBindSub"];
    delete ctx.session["ssoBindTimestamp"];
    ctx.session.save();

    operationLogger.info("user_login", {
      operator_ip: ctx.ip,
      operator_name: userName,
      login_result: true,
      login_method: "sso_bind_current"
    });

    logger.info(`[SSO] User ${userName} bound to SSO sub (current session): ${ssoSub}`);
    ctx.body = true;
  }
);

// [Admin] Unbind SSO from a user — DISABLED by team policy.
// SSO binding is the single login identity; no account may lose it.
// (Provider-change mass-unbind stays available via settings unbindAllSso.)
router.put(
  "/unbind",
  permission({ level: ROLE.ADMIN }),
  validator({ body: { uuid: String } }),
  async (ctx: Koa.ParameterizedContext) => {
    ctx.status = 403;
    ctx.body = $t("TXT_CODE_sso_unbind_disabled");
  }
);

export default router;
