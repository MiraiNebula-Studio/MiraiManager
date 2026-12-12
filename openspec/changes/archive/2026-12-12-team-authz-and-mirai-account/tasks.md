# Tasks

## 1. Permission point foundation (common + panel)

- [x] 1.1 Add `common/src/permission_points.ts` exporting the point catalog (`user:manage`, `instance:create`, `instance:operate`, `node:view`, `node:manage`, `settings:write`, `market:manage`, `telemetry:manage`, `SUPER = "*"`) with doc comments; alias `@common/*` per existing tsconfig paths. Verify: `cd common && npm run build`
- [x] 1.2 Extend `panel/src/app/entity/user.ts`: `permissionPoints?: string[]`, `allowedNodes?: string[]`, `ROLE.SUPER_ADMIN = 100` constant. Verify: `cd panel && npm run build`
- [x] 1.3 Extend `panel/src/app/service/permission_service.ts`: `hasPoints(user, ...required)`, `isSuperAdmin(user)`, node branch in `isHaveInstance` (`allowedNodes.includes(daemonId)`), point-aware `isTopPermission`. Unit tests: point coverage, node grant covers instance, legacy user unaffected, `*` passes all. Verify: `cd panel && npm test`

## 2. Middleware integration

- [x] 2.1 Rework `panel/src/app/middleware/permission.ts`: optional `points?: string[]` in `IPermissionCfg`; evaluation = point check OR legacy numeric check; API-key holders use the same dual check; super admin short-circuits. Unit tests: point-only pass, level-only pass, neither fails, super admin passes, API-key path. Verify: `cd panel && npm test`
- [x] 2.2 Audit exact-level comparisons to be super-admin-safe: `passport_service.ts:69` (session role), `middleware/limit.ts:17`, `middleware/precheck.ts:18`, `manage_user_router.ts:46-50` (admin-count checks must count `permission >= 10`). Unit tests for each guarded branch. Verify: `cd panel && npm test`

## 3. Super administrator protections + bootstrap

- [x] 3.0 Bootstrap flow: new panel surface (settings card or `/auth/sso/bootstrap`) with Client ID + Client Secret form; saving stores `ssoIssuer=https://account.mirainebula.top`, `ssoClientId`, `ssoClientSecret`, `ssoEnabled=true`; authorize redirect sets session `ssoBootstrapSuper`; callback branch creates the `*` holder from `preferred_username` when none exists (re-bind path requires an authenticated `*` session, per design D6). Unit tests: fresh bootstrap creates super admin + binds + logs in; existing `*` without super session refused; marker cleared after use. Verify: `cd panel && npm test`
- [x] 3.1 In `manage_user_router.ts`: reject delete/demote/password-reset targeting a `*` holder by a caller without `*`; reject mutations leaving zero `*` holders; reject granting points the caller does not hold (unless `*`). Localized errors `TXT_CODE_super_admin_protected`, `TXT_CODE_last_super_admin`, `TXT_CODE_point_grant_denied`. Unit tests: each rejection + allowed path by super admin. Verify: `cd panel && npm test`

## 4. Node assignment

- [x] 4.1 New routes in `manage_user_router.ts` (or `nodes_router.ts`): PUT replace-list assignment validating daemonIds via `RemoteServiceSubsystem`; ordinary administrators restricted to their own `allowedNodes` unless `*`. Unit tests: replace semantics, unknown daemon rejected, restricted administrator, super admin unrestricted. Verify: `cd panel && npm test`
- [x] 4.2 Open node-scoped reads to point holders: `/service/remote_services_list`, `/remote_services_system`, daemon status routes accept `node:view` holders and filter results to the caller's `allowedNodes` when not administrator. Unit tests: filtered list, unfiltered for admin, no grant = 403. Verify: `cd panel && npm test`
- [x] 4.3 Frontend: node grant editor in user management dialog; node list rendering already server-filtered. i18n keys zh_CN/en_US (+ fallbacks). Verify: `cd frontend && npm run type-check && npm test`

## 5. SSO registration allowlist

- [x] 5.1 Add `ssoAllowlist` block to `panel/src/app/entity/setting.ts` with validation in `settings_router.ts` (unique safe-name usernames, permission presets, optional points/instances/nodes). Unit tests: validation accept/reject paths. Verify: `cd panel && npm test`
- [x] 5.2 Auto-provision branch in `sso_router.ts` callback: unbound subject → `preferred_username` → allowlist match → create user (`permission` + `permissionPoints` + optional pre-assignments) → `bindSso` → login; no match → bind page with localized `TXT_CODE_sso_not_allowlisted`. Unit tests: provision path, refusal path, existing-bound unaffected, rename-cannot-hijack (sub stays binding key). Verify: `cd panel && npm test`
- [x] 5.3 SSO-only hardening: refuse credential binding when `ssoOnlyMode`; login-page warning rendering test. Verify: `cd panel && npm test && cd ../frontend && npm test`

## 6. Frontend permission surfaces

- [x] 6.1 `useAppStateStore.ts` `isAdmin` → super-admin aware (`permission >= 10`); add `can(point)` helper reading the user's point set from `/overview` payload (extend login settings + overview status with `permissionPoints`, `allowedNodes`). Verify: `cd frontend && npm run type-check`
- [x] 6.2 Points editor + node grants + allowlist editor in Settings/user management widgets; i18n keys zh_CN/en_US (+ fallbacks). Verify: `cd frontend && npm run type-check && npm test && npm run lint`

## 7. Documentation & full verification

- [x] 7.1 Document MiraiAccount integration values (issuer, scopes, claims, client setup steps) in `docs/`; settings descriptions updated. Verify: review
- [x] 7.2 Full gate: `cd common && npm test && cd ../daemon && npm test && cd ../panel && npm test && cd ../frontend && npm test`; backend integration suite `npm run test:integration`; grep gate: no new hardcoded Chinese in panel/frontend source (i18n only)
