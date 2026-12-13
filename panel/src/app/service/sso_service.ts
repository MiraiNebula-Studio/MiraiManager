import * as oidc from "openid-client";
import Koa from "koa";
import { systemConfig } from "../setting";
import { logger } from "./log";
import crypto from "crypto";

// ─── Pinned MiraiAccount identity ───

// Third-party sign-in is exclusively MiraiAccount; the issuer is a build-time
// constant, not a configuration item. The settings router and the install-time
// bootstrap endpoint both write this exact value, and
// SystemConfig.normalizeDeprecatedFields() overwrites any stale stored value
// at load time.
export const MIRAI_ACCOUNT_ISSUER = "https://account.mirainebula.top";

// ─── Token Endpoint client authentication ───

const SSO_TOKEN_AUTH_METHODS = ["auto", "client_secret_basic", "client_secret_post"] as const;
type SsoTokenAuthMethod = (typeof SSO_TOKEN_AUTH_METHODS)[number];

function getTokenAuthMethod(): SsoTokenAuthMethod {
  const method = systemConfig?.ssoTokenAuthMethod as SsoTokenAuthMethod;
  return SSO_TOKEN_AUTH_METHODS.includes(method) ? method : "auto";
}

// Delegating ClientAuth: the method is resolved on every token request, so a
// config change takes effect immediately without rebuilding the cached Configuration.
function buildClientAuth(): oidc.ClientAuth {
  const basic = oidc.ClientSecretBasic();
  const post = oidc.ClientSecretPost();
  return (as, client, body, headers) => {
    const method = getTokenAuthMethod();
    const useBasic =
      method === "client_secret_basic"
        ? true
        : method === "client_secret_post"
          ? false
          : // auto: follow the discovery document, keep posting when it says nothing
            as.token_endpoint_auth_methods_supported?.includes("client_secret_basic") === true;
    (useBasic ? basic : post)(as, client, body, headers);
  };
}

// ─── OIDC Cache ───

let cachedConfig: oidc.Configuration | null = null;
let cachedConfigKey = "";

function oidcConfigKey(): string {
  return crypto
    .createHash("sha256")
    .update(
      [systemConfig?.ssoIssuer, systemConfig?.ssoClientId, systemConfig?.ssoClientSecret].join("\n")
    )
    .digest("hex");
}

export async function getOIDCConfig(): Promise<oidc.Configuration> {
  if (!systemConfig) throw new Error("System config not initialized");
  if (!systemConfig.ssoEnabled) throw new Error("SSO is not enabled");
  if (!systemConfig.ssoIssuer || !systemConfig.ssoClientId || !systemConfig.ssoClientSecret) {
    throw new Error("SSO configuration is incomplete");
  }

  const configKey = oidcConfigKey();
  if (cachedConfig && cachedConfigKey === configKey) {
    return cachedConfig;
  }

  try {
    const issuerUrl = new URL(systemConfig.ssoIssuer);
    cachedConfig = await oidc.discovery(
      issuerUrl,
      systemConfig.ssoClientId,
      systemConfig.ssoClientSecret,
      buildClientAuth()
    );
    cachedConfigKey = configKey;
    logger.info(
      `[SSO] OIDC discovery completed for: ${systemConfig.ssoIssuer} (token endpoint auth: ${getTokenAuthMethod()})`
    );
    return cachedConfig;
  } catch (err: any) {
    cachedConfig = null;
    cachedConfigKey = "";
    logger.error("[SSO] OIDC discovery failed: " + err.message);
    throw new Error("OIDC discovery failed. Check server logs for details.");
  }
}

export async function verifyIssuer(issuer: string, clientId: string, clientSecret: string): Promise<void> {
  try {
    const issuerUrl = new URL(issuer);
    await oidc.discovery(issuerUrl, clientId, clientSecret, buildClientAuth());
  } catch (err: any) {
    logger.error("[SSO] Issuer verification failed: " + err.message);
    throw new Error(`SSO Issuer verification failed: unable to reach ${issuer}/.well-known/openid-configuration`);
  }
}

// ─── Crypto helpers ───

export function generateState(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function generateNonce(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function generateCodeVerifier(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function generateCodeChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier).digest("base64url");
}

// ─── Build Authorization URL (OIDC) ───

export async function buildAuthorizationUrl(
  state: string,
  nonce: string,
  codeVerifier: string,
  callbackUrl: string
): Promise<string> {
  if (!systemConfig) throw new Error("System config not initialized");
  const codeChallenge = generateCodeChallenge(codeVerifier);

  // OIDC mode: MiraiAccount requires the openid scope for ID-token issuance;
  // a configured non-empty value overrides, but always union openid.
  const config = await getOIDCConfig();
  const configuredScopes = systemConfig.ssoScopes?.trim();
  const scopeSet = new Set((configuredScopes || "openid profile").split(/\s+/));
  scopeSet.add("openid");
  const scopes = Array.from(scopeSet).join(" ");
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: callbackUrl,
    scope: scopes,
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256"
  });
  return url.href;
}

// ─── OIDC Callback Handler ───

export async function handleOIDCCallback(
  callbackUrl: URL,
  expectedState: string,
  expectedNonce: string,
  codeVerifier: string
): Promise<{ sub: string; claims: Record<string, unknown> }> {
  const config = await getOIDCConfig();

  const tokens = await oidc.authorizationCodeGrant(config, callbackUrl, {
    pkceCodeVerifier: codeVerifier,
    expectedState,
    expectedNonce,
    idTokenExpected: true
  });

  const claims = tokens.claims();
  if (!claims || !claims.sub) {
    throw new Error("Invalid id_token: missing sub claim");
  }

  return {
    sub: String(claims.sub),
    claims: claims as Record<string, unknown>
  };
}

// ─── Callback (redirect_uri) Resolution ───

// The redirect_uri is a security boundary: it must NOT be derived from
// client-controlled request headers. A forwarded host is trusted only when
// it is explicitly allowlisted (ssoAllowedRedirectHosts) AND reverse-proxy mode
// is enabled. An empty allowlist means "trust no forwarded header at all".
function isTrustedRedirectHost(host: string): boolean {
  if (!systemConfig) return false;
  const allow = (systemConfig.ssoAllowedRedirectHosts || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return allow.length > 0 && allow.includes(host.toLowerCase());
}

// Resolve the callback (redirect_uri) used to build the authorization URL.
// Resolution order:
//   1. `ssoCallbackUrl` (explicit admin config) wins unconditionally.
//   2. Only when reverse-proxy mode is enabled AND the forwarded host is on the
//      `ssoAllowedRedirectHosts` allowlist may `X-Forwarded-Proto/Host` be used.
//   3. Otherwise derive from server-side config (`ssl`/`httpIp`/`httpPort`).
// `Host` / `X-Forwarded-*` are NEVER trusted without an explicit allowlist.
export function getCallbackUrl(ctx?: Koa.ParameterizedContext): string {
  if (!systemConfig) throw new Error("System config not initialized");
  const prefix = systemConfig.prefix || "";

  if (systemConfig.ssoCallbackUrl) return systemConfig.ssoCallbackUrl;

  if (ctx && systemConfig.reverseProxyMode) {
    const proto = (ctx.get("X-Forwarded-Proto") || "https").split(",")[0].trim();
    const host = (ctx.get("X-Forwarded-Host") || "").split(",")[0].trim();
    if (host && isTrustedRedirectHost(host)) {
      return `${proto}://${host}${prefix}/api/auth/sso/callback`;
    }
  }

  const proto = systemConfig.ssl ? "https" : "http";
  const host =
    systemConfig.httpIp && systemConfig.httpIp !== "0.0.0.0" ? systemConfig.httpIp : "localhost";
  const port = systemConfig.httpPort || 23333;
  return `${proto}://${host}:${port}${prefix}/api/auth/sso/callback`;
}

export function getPublicSsoConfig() {
  if (!systemConfig) return null;
  if (!systemConfig.ssoEnabled) return null;
  return {
    enabled: systemConfig.ssoEnabled,
    onlyMode: systemConfig.ssoOnlyMode,
    autoRedirect: systemConfig.ssoAutoRedirect
  };
}
