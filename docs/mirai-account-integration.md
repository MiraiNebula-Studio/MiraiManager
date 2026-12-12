# MiraiAccount Integration (SSO)

How the MiraiManager panel integrates with the team identity provider
MiraiAccount (`https://account.mirainebula.top`), and how the permission /
registration model works.

## Identity provider facts (verified 2026-12-12)

- Issuer: `https://account.mirainebula.top`
- Discovery: `/.well-known/openid-configuration`
- Endpoints: authorize `/oauth2/authorize`, token `/api/oauth2/token`,
  userinfo `/api/oauth2/userinfo`, JWKS `/.well-known/jwks.json`
- ID token signing: RS256; PKCE code challenge `S256`
- Token auth methods: `client_secret_post`, `client_secret_basic`
- Scopes: `openid profile email`
- Userinfo claims: `sub` (stable account id), `preferred_username`/`name`,
  `email` — **no roles or permissions**; all authorization decisions stay
  panel-side.

## Panel configuration

Settings → SSO:

1. `ssoIssuer` = `https://account.mirainebula.top`
2. Register an OAuth2 client on MiraiAccount, then enter its
   `ssoClientId` / `ssoClientSecret` (the callback URL shown in the settings
   card must be registered as the client's redirect URI).
3. `ssoOnlyMode` — when enabled, password login AND password-based SSO
   binding are both refused; accounts only come through MiraiAccount.

Saving the bootstrap form (Client ID + Secret) sets these fields and enables
SSO in one step.

## Super administrator bootstrap

The first super administrator is created through MiraiAccount authorization:

1. Save Client ID + Client Secret (bootstrap card or settings).
2. The panel redirects to `/api/auth/sso/bootstrap` → MiraiAccount authorize.
3. On callback, when no `*` holder exists, the authorized subject's username
   becomes the super-administrator account (`permission = 100`, points
   `["*"]`), the subject is bound, and the operator is logged in.
4. When a super administrator already exists, initiating bootstrap requires
   an authenticated super-admin session (replacement / re-bind scenario).

## Registration allowlist (team onboarding)

Administrators maintain `ssoAllowlist` in settings: usernames allowed to
auto-provision on first MiraiAccount login. Each entry carries:

- `permission` — numeric preset (1/5/10/100)
- `permissionPoints` — optional point preset (e.g. `["instance:operate"]`)
- `instances` / `nodes` — optional pre-assignment

First login with a matching `preferred_username` creates the account, binds
the subject, and logs in. Unlisted usernames are refused
(`sso_not_allowlisted`). The binding key is always the IdP `sub`, so a
username rename upstream cannot hijack an existing binding.

## Permission model

Authorization is dual-track:

- **Permission points** (new): routes may declare required points
  (`user:manage`, `instance:create`, `instance:operate`, `node:view`,
  `node:manage`, `settings:write`, `market:manage`, `telemetry:manage`,
  `*`). A user whose granted set covers the requirement passes regardless
  of numeric level. Catalog lives in `common/src/permission_points.ts`.
- **Numeric ladder** (legacy, unchanged): ADMIN=10, USER=1, GUEST=0, BAN<0,
  100 = super administrator compat value. Users without a point set behave
  exactly as before.

`*` (super administrator) passes every gate. Protections:

- Administrators cannot delete/demote/password-reset a super administrator,
  cannot create super administrators via the ordinary route (bootstrap only),
  and cannot grant points or nodes they do not hold themselves.
- The last super administrator cannot be removed or demoted.

## Node assignment

Administrators assign whole nodes (`allowedNodes`, daemonIds) per user via
`PUT /auth/manage_user/nodes`. Effects:

- Node-scoped list endpoints (`/service/remote_services_list`,
  `/remote_services_system`) open to `node:view` holders and are filtered
  server-side to the caller's granted nodes.
- Every instance on a granted node passes the ownership check for that user
  (no per-instance assignment needed).
- Instance-scoped operation rules are otherwise unchanged.

## Operations quick reference

| Task | Where |
| --- | --- |
| Bootstrap first super admin | Settings bootstrap card → MiraiAccount authorize |
| Add teammate | Settings → SSO allowlist → add username + preset |
| Grant a whole node | User management → node grants |
| Fine-grained access | User management → permission points |
| Disable password login | Settings → SSO-only mode |
