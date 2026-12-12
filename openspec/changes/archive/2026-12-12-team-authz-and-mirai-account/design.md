# Design

## Context

MiraiAccount is an OIDC provider (issuer `https://account.mirainebula.top`, RS256 ID tokens, PKCE S256, token auth `client_secret_post`/`client_secret_basic`, scopes `openid profile email`). Its userinfo claims (verified from `server/lib/oidc.ts` `buildUserClaims`) carry only `sub`, `preferred_username`/`name`, `email` — no roles or permissions. Therefore all authorization decisions stay panel-side; MiraiAccount is purely an identity provider.

The panel already has a working SSO skeleton (discovery cache, PKCE, bind/unbind, `ssoOnlyMode` at `login_router.ts:24`). This change builds on it instead of adding a second login path.

## Goals / Non-Goals

**Goals**
- Permission-point authorization with a compatibility bridge from the numeric model.
- Super-administrator semantics that administrators cannot touch.
- Node-level grants that open node-scoped reads and cover all instances on granted nodes.
- Allowlist-driven auto-provisioning on first MiraiAccount login.
- Zero-dependency addition (no new npm packages).

**Non-Goals**
- Modifying MiraiAccount (no new claims/scopes requested from the IdP side).
- Public/open registration (the panel keeps having no public register route).
- Per-route UI hiding beyond existing `isAdmin`-gated components.

## Decisions

### D1 — Permission points as a stored set with numeric fallback

`User.permissionPoints?: string[]` (persisted via the existing `StorageSubsystem` JSON; absent = legacy behavior). Catalog constants live in `common` (`permission_points.ts`): `user:manage`, `instance:create`, `instance:operate`, `node:view`, `node:manage`, `settings:write`, `market:manage`, `telemetry:manage`, `*` (super).

Middleware evaluation order: unsafe-test bypass → speed limit → API-key path (key holder's points checked identically) → point check `required ⊆ granted` → legacy numeric check `level ≤ permission`. A route passes when either passes; new routes declare required points; existing routes keep their numeric `level` so the migration is behavior-preserving until an operator populates points. `isTopPermission` becomes `granted.has("*") || permission >= 10`.

Why not points-only: 107 numeric call sites and the frontend `permission === 10` comparisons would all move in one change; the bridge keeps each subsystem independently revertible. Points become authoritative for anything they cover the moment an entry exists — no flag day.

### D2 — Super administrator via `*` point + `permission = 100` compat value

`ROLE.SUPER_ADMIN = 100` is added for readability, but every gate keeps using points or `>=10` so a super admin passes everything. Protections live at the mutation surfaces (`manage_user_router`): reject deleting/demoting/password-resetting a `*` holder by anyone lacking `*`; reject changes that would leave zero `*` holders; administrators cannot grant points they do not hold. Super admin may bind SSO (user decision) — binding does not alter their points.

Exact-`===10` call sites (`passport_service.ts:69` session role, `limit.ts:17`, `precheck.ts:18`, `manage_user_router.ts:46-50`) are audited to `>= 10` or point-aware so a super admin is never misclassified as a plain user; the frontend `isAdmin` computed becomes `permission >= 10 || points includes node/instance admin points` (rendering only — authorization stays server-side).

### D3 — Node grants as a per-user `allowedNodes: string[]`

Stored on the user entity like `instances`. `isHaveInstance(user, daemonId, instanceUuid)` returns true when `allowedNodes.includes(daemonId)`. Assignment endpoints (PUT `/manage_user/nodes` style, ADMIN + `node:manage` point): replace the list atomically, validating daemonIds against `RemoteServiceSubsystem`. Ordinary administrators may only grant nodes from their own `allowedNodes` (or all nodes if they hold `*`).

Node-scoped reads open to point-holding users: `/service/remote_services_list`, `/remote_services_system`, daemon status — filtered to the caller's `allowedNodes` when the caller is not an administrator. The frontend node list already renders from `remote_services_list`; filtering server-side keeps the client unchanged.

### D4 — Allowlist auto-provisioning hooks the existing bind-pending branch

At the SSO callback, when the subject is unbound: today the flow redirects to `#/sso/bind`. New branch first: resolve `preferred_username` → allowlist entry → create user (`permission` preset + `permissionPoints` preset + optional pre-assigned instances/nodes) → `bindSso` → login. No match → redirect to bind page with `?error=not_allowed` and a localized message; the credential-bind path stays for operators. Session key `ssoBindSub` and the 10-minute TTL are unchanged.

Allowlist storage: a new `ssoAllowlist: Array<{ userName: string; permission: number; permissionPoints?: string[]; instances?: Array<IUserApp>; nodes?: string[] }>` block in `SystemConfig` (validated in `settings_router.ts`: unique usernames, safe-name pattern, levels in {1,5,10} ∪ presets carrying points). Admin CRUD via PUT `/setting` (existing settings surface) plus a dedicated GET for the UI.

### D5 — SSO-only mode

`login_router.ts:24` already rejects password login when `ssoEnabled && ssoOnlyMode`. This change adds: same rejection on the bind-by-credential endpoint when SSO-only (forces SSO for every account including new allowlist entries), a login-page test pinning the warning rendering, and documentation of the MiraiAccount values in `docs/` and the settings description.

### D6 — Super administrator bootstrap via MiraiAccount authorization (user-approved amendment)

Creating the super administrator requires direct authorization at MiraiAccount. The bootstrap surface presents a Client ID + Client Secret form (for an OAuth2 client registered on MiraiAccount); saving stores the standard SSO fields (`ssoIssuer=https://account.mirainebula.top`, `ssoClientId`, `ssoClientSecret`, `ssoEnabled=true`), then the panel redirects to the existing `/api/auth/sso/authorize`. The authorization request carries a session flag `ssoBootstrapSuper`. On callback:

- **No `*` holder exists** (fresh install): the authorized subject's `preferred_username` becomes the account name; the account is created with `permission = 100`, `permissionPoints = ["*"]`, bound to the subject (`bindSso`), and logged in. The bootstrap flag is cleared.
- **A `*` holder already exists**: initiating the bootstrap redirect requires an authenticated super-admin session (re-bind / replacement scenario); a callback whose flag was set without such a session is refused and cleared.

The legacy local first-run install path remains available unchanged (assumption recorded: bootstrap is an additional path, not a replacement). Misconfigurations surface as the standard SSO error redirect.

## Key trade-off accepted

Points + numeric bridge means two sources of truth during migration. Accepted deliberately: the alternative (hard cutover) risks locking operators out; the bridge lets the team populate points incrementally and the numeric ladder remains the default for accounts that never receive a point entry.

## Risks / Trade-offs

- `[medium]` Auto-provisioning on SSO callback creates accounts from IdP-supplied usernames → mitigated: allowlist is the only provisioning path, usernames validated against the safe-name pattern, and `sub` remains the binding key (a username rename on the IdP cannot hijack an existing binding).
- `[low]` Node-granted users see all instances on a node via list endpoints → intended capability; instance-scoped operations still require ownership or admin (unchanged).
- `[low]` `*` holders bypass every gate → by definition; last-super-admin protection prevents lockout, not privilege.

## Open Questions

(none — resolved with user: point model chosen; allowlist entries carry permissions; super admin may bind SSO)
