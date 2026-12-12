# Proposal

## Why

The panel is operated for a fixed team, but its authorization model is a single numeric ladder (ADMIN=10 / USER=1) with per-instance assignment only. Three gaps motivate this change:

1. There is no super-administrator: every administrator is equal, so any ADMIN can delete or demote any other ADMIN, and there is no account class that survives operator mistakes.
2. Administrators cannot delegate a whole node (daemon): a user sees exactly the instances explicitly assigned to them, and every daemon-scoped route is ADMIN-gated. Granting "manage everything on node X" requires assigning every instance one by one.
3. Onboarding requires manual account creation: the team's identity provider MiraiAccount (https://account.mirainebula.top, an OIDC provider already integrated via the panel's SSO skeleton) has no way to pre-authorize panel accounts, so every new teammate needs an administrator to create a user, then bind SSO manually.

The requested model: a super-administrator role, node-level assignment to users and ordinary administrators, MiraiAccount-based registration where administrators pre-register allowed usernames (with pre-allocated permissions) and first SSO login auto-provisions the account, an option to allow only MiraiAccount login, and finer-grained permissions.

## What Changes

- **Permission points (user-selected model)**: authorization switches from a single numeric level to a permission-point model. A new `PermissionPoint` catalog (stable string codes, e.g. `user:manage`, `instance:create`, `node:view`, `settings:write`, `telemetry:manage`) is checked by the route middleware; every user has a set of granted points. The numeric `permission` field is retained as the compatibility layer: ADMIN=10 maps to the full point set, USER=1 to the user base set, and the middleware accepts a user whose point set covers the route's required point OR whose numeric level still passes the legacy check (migration-safe, points authoritative once populated). Super-administrator is a point set that always passes (`*:all`).
- **Super administrator**: new role above administrator. A super admin cannot be deleted, demoted, or password-reset by an administrator; last-super-admin protection applies; administrators cannot grant permission points they do not hold. Super admin accounts may bind MiraiAccount SSO like any account (user-selected).
- **Node assignment**: new per-user `allowedNodes` list of daemonIds. Administrators can assign nodes to regular users and ordinary administrators. A user with node grants sees those nodes and all instances on them (read/operate per instance rules); node-scoped read routes (`/service/remote_services_list`, `/environment` reads, daemon status) open to users holding the corresponding points limited to their granted nodes. Ordinary administrators holding `node:manage` may themselves re-assign only nodes they hold. `isHaveInstance` gains a node-level branch.
- **MiraiAccount registration allowlist**: administrators maintain a per-username allowlist; each entry carries the permission preset (points and/or compatibility level) and optional instance/node pre-assignment. When an SSO callback delivers a subject whose `preferred_username` matches an allowlist entry and no account is bound, the panel auto-creates the account with the preset and binds the subject. Usernames not on the allowlist are refused with a localized error. Legacy credential bind flow is unchanged.
- **SSO-only login**: the existing `ssoOnlyMode` is the single switch; the proposal only adds verification coverage and documents the MiraiAccount issuer values (issuer `https://account.mirainebula.top`, scopes `openid profile email`, claims `sub`/`preferred_username`/`email` — verified against the live discovery document and userinfo implementation).

## Capabilities

### New Capabilities

- `permission-points`: permission point catalog, grant model, middleware evaluation, super-administrator semantics.
- `node-assignment`: per-user node grants, visibility and route gating for node-scoped reads, assignment management surface.
- `sso-registration-allowlist`: administrator-managed username allowlist with permission presets and SSO auto-provisioning.

### Modified Capabilities

- `user-management`: Authorization Levels requirement gains the point-model overlay and super-administrator protections; Administrative User Editing/Deletion gain super-admin guards.
- `user-authentication`: SSO Login/Binding requirements gain the allowlist auto-provision path; SSO-only mode behavior is pinned.

## Impact

- `panel/src/app/entity/user.ts`: `allowedNodes`, permission point storage, `ROLE.SUPER_ADMIN` constant (compat).
- `panel/src/app/entity/setting.ts` / `panel/src/app/routers/settings_router.ts`: allowlist config block, validation.
- `panel/src/app/middleware/permission.ts`: point-based evaluation (required-point per route), super-admin pass-through.
- `panel/src/app/service/permission_service.ts`: `isHaveInstance` node branch, point-check helpers, super-admin helpers.
- `panel/src/app/service/sso_service.ts` / `sso_router.ts`: allowlist auto-provision branch at callback; claims already carry `preferred_username`.
- `panel/src/app/routers/manage_user_router.ts`: super-admin guards; allowlist CRUD; node assignment endpoints (or a dedicated router).
- `panel/src/app/routers/daemon_router.ts` + `environment_router.ts`: open read routes to node-granted users (filter results to granted nodes).
- `frontend/src`: user management dialogs (points editor, node grants, allowlist editor), login SSO-only warning already present; `isAdmin` computed (`useAppStateStore.ts:43`) becomes super-admin aware.
- `languages/`: new keys for allowlist/points/node-assignment errors (zh_CN + en_US + fallbacks).
- Tests: panel vitest for middleware/points/super-admin guards/allowlist provisioning; integration coverage for node-scoped visibility.
