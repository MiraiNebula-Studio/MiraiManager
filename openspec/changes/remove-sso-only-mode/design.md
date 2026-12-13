# Design

## Context

`ssoOnlyMode` is a persisted boolean on `SystemConfig` (`panel/src/app/entity/setting.ts:136`, default `false`) reached by five surfaces (verified in the 2026-12-13 tree):

- Write path: `settings_router.ts:200` — `if (config.ssoOnlyMode != null) systemConfig.ssoOnlyMode = Boolean(config.ssoOnlyMode)`.
- Read path 1 — login gate: `login_router.ts:25-42`. When SSO is enabled and the toggle is on, the login route resolves the submitted username first: the super administrator falls through to the normal credential flow; everyone else gets the `TXT_CODE_login_super_only` refusal.
- Read path 2 — bind gate: `sso_router.ts:501-505`. `POST /auth/sso/bind` refuses credential binding with `TXT_CODE_sso_only_bind_refused` while the toggle is on.
- Read path 3 — public config: `sso_service.ts:224` reports `onlyMode` on `/api/auth/sso/config`.
- Frontend: `Settings.vue:1192-1211` renders the form section; `LoginCard.vue:192` selects the sso-only panel when `ssoInfo.enabled && ssoInfo.onlyMode`; types at `frontend/src/types/index.ts:109` and `frontend/src/services/apis/index.ts:303`.

Independent of the toggle, `passport_service.login` (`passport_service.ts:45-52`) already refuses credential login for every non-super-administrator account. The login-router gate therefore duplicates the policy whenever the toggle is on — it adds nothing except a conditional that can be switched off.

The login card currently renders three variants:

1. sso-only (`LoginCard.vue:192-313`): MiraiAccount button, rescue switch, credential form with warning + `NEED_SET_PASSWORD` + 2FA handling, back link. This is what production shows today (toggle on).
2. SSO-first (`LoginCard.vue:315-426`): MiraiAccount button, "switch to password" link, credential form with a generic warning + 2FA (no `NEED_SET_PASSWORD` form), back link.
3. Password-only (`LoginCard.vue:428+`): plain credential form for SSO-disabled states.

Spec surface: `openspec/specs/user-authentication/spec.md` mentions SSO-only mode in the Password Login requirement (line 10), the SSO Login requirement (line 139), and a dedicated scenario (lines 156-159); the SSO Discovery requirement (line 245) lists only-mode among public fields.

The in-flight OpenSpec change `2026-12-13-reserved-users` also modifies `user-authentication`, but its delta never references SSO-only mode (grep-verified): no artifact conflict.

## Goals / Non-Goals

**Goals**

- One login surface for the SSO-enabled state: MiraiAccount first, super-administrator rescue behind the existing switch — no configuration-dependent panel swapping.
- Delete the toggle end-to-end: entity field, settings write path, settings UI, public config field, frontend types, tests, i18n keys.
- Keep every currently-shipped behavior that matters: super-admin rescue login (including `NEED_SET_PASSWORD`), credential-bind refusal, allowlist/bootstrap provisioning.

**Non-Goals**

- Re-designing the login page beyond merging panels 1 and 2.
- Touching `passport_service.login` (its policy gate is already unconditional and stays the single authority).
- Removing the SSO-disabled password-only panel (needed for OOBE / first-run install).
- Data migration: stale `ssoOnlyMode` in old `config.json` files is ignored by the storage layer (see D3) and may remain on disk.

## Decisions

### D1 — Pin the toggle-on behavior; do not resurrect the toggle-free "SSO-first" convenience

After removal, the SSO-enabled login page equals today's production rendering: the MiraiAccount button is the only entry and the credential form is reachable only through the rescue switch. The SSO-first variant's freely switchable password form assumed password login is broadly available; under the team policy it is not (only the super administrator), so that surface was already misleading and is retired with the toggle.

Why not keep both surfaces switchable by some other flag: the point of this change is fewer login-surface permutations, not a renamed toggle. Any future re-introduction of a broader password policy is a new decision with its own spec.

### D2 — The merged panel is the sso-only variant, because it is the functional superset

The sso-only panel carries the rescue warning copy, the `NEED_SET_PASSWORD` set-password form, and the 2FA input; the SSO-first panel's form lacks the `NEED_SET_PASSWORD` branch. Keeping the sso-only template and deleting the SSO-first template preserves every capability. `showPasswordLogin` remains the single state ref driving the swap; the `v-if="ssoInfo?.enabled && ssoInfo?.onlyMode"` branch becomes `v-if="ssoInfo?.enabled"`.

### D3 — No `normalizeDeprecatedFields` pin for the removed field

`StorageSubsystem.defineAttr` (`common/src/system_storage.ts:66-80`) copies only keys that exist on the class instance; a stale `ssoOnlyMode` in an old `config.json` is silently dropped at load and re-serializes without it on the next save. This matches the `ssoProviderName`/`ssoIconUrl` retirement precedent (also removed outright without a pin).

### D4 — Bind refusal becomes unconditional, same error key

`POST /auth/sso/bind` drops the `systemConfig?.ssoOnlyMode` condition and always returns the localized `TXT_CODE_sso_only_bind_refused`. The key's wording ("SSO-only login is enabled…") is re-worded across locales to not reference a mode ("Password-based binding is disabled; sign in with MiraiAccount instead.") since the condition no longer exists. The route keeps its SSO-enabled precheck and session/TTL handling unchanged. `ssoBindStatus` and the logged-in bind endpoint (`ssoBindCurrent`) are untouched.

### D5 — i18n scope: delete the mode keys, keep the operational keys

Deleted across all 12 locales: `TXT_CODE_SSO_ONLY_MODE`, `TXT_CODE_SSO_ONLY_MODE_DESC`. Re-worded across all 12 locales: `TXT_CODE_sso_only_bind_refused`. Deleted only if grep proves them unused after the LoginCard merge (expected): `TXT_CODE_LOGIN_SWITCH_PASSWORD`, `TXT_CODE_LOGIN_BACK_MIRAI`, `TXT_CODE_LOGIN_PASSWORD_WARN_TITLE`, `TXT_CODE_LOGIN_PASSWORD_WARN_DESC`. Kept: all `TXT_CODE_LOGIN_RESCUE_*`, `TXT_CODE_login_super_only`, `TXT_CODE_login_setpassword_*`.

## Risks / Trade-offs

- **Production parity**: production runs the toggle on, so the merged page matches what users see today; the only visible change is for hypothetical deployments running the toggle off (none known — the setting was introduced 2026-12-12 together with this fork's SSO rollout).
- **Regression surface in LoginCard**: merging two large template branches risks dangling refs (e.g. `TXT_CODE_LOGIN_*` keys). Mitigated by the grep-zero-residue gate in tasks and frontend type-check + tests.
- **Test rewrite breadth**: `login_only_mode_rescue.test.ts` drives the real route under both toggle states; it becomes the unconditional super-admin-policy test. `sso_config_route.test.ts` and `login_need_setpassword.test.ts` lose the field from fixtures.

## Migration

None. No stored data needs rewriting; the frontend build replaces the old bundle; the panel restart picks up the new code. Stale `config.json` keys are ignored (D3).
