# Proposal

## Why

The "SSO only mode" setting (`ssoOnlyMode`) was a per-deployment toggle: when enabled together with SSO, it disabled password login for everyone except the super administrator rescue path, and refused credential-based SSO binding. Since then the team's direction has settled: third-party sign-in is exclusively MiraiAccount, the issuer is pinned, and SSO enablement itself is no longer configurable (build-time constant, settings API ignores `ssoEnabled`/`ssoIssuer`). A free-floating toggle that can turn password login back on for everyone contradicts that direction, adds a settings surface that must be kept secure, and leaves deployments in states the login UI has to model with three separate panel variants.

The login page already behaves correctly for the team's target state when the toggle is on: MiraiAccount is the single visible entry, password login exists only as the super administrator rescue path, and credential binding is refused. That is the behavior to keep — permanently, with no switch.

## What Changes

- **Remove the `ssoOnlyMode` configuration item**:
  - The settings page loses the "SSO Only Mode" form section (title, description, yes/no select).
  - `PUT /overview/setting` no longer accepts `ssoOnlyMode`; incoming values are ignored.
  - `GET /overview/setting` no longer reports the field.
- **Pin the behavior permanently (was: toggle-on behavior)**:
  - Password login accepts only the super administrator (existing team credential policy in `passport_service.login`); the login router drops the `ssoOnlyMode`-conditional refusal branch and the rescue-window comment, because the shared policy gate already enforces the same rule unconditionally.
  - Credential-based SSO binding (`POST /api/auth/sso/bind`) is refused unconditionally with the existing localized error (third-party accounts arrive via allowlist provisioning or bootstrap, never password binding).
  - The public SSO config (`/api/auth/sso/config`) stops reporting `onlyMode`; `SsoPublicConfig` loses the field.
- **Login card collapses to one surface**: the sso-only panel (MiraiAccount button + rescue link) and the SSO-first panel (MiraiAccount button + switchable password form) merge into a single layout: the MiraiAccount button is the primary entry, and the password form is reachable only through the existing super-administrator rescue switch, with the rescue warning. The plain password-only panel remains for SSO-disabled states (OOBE / pre-bootstrap).
- **Entity and type cleanup**: `SystemConfig.ssoOnlyMode` field removed; legacy stored config values are ignored automatically (the storage layer only copies keys that exist on the class instance — verified `common/src/system_storage.ts` `defineAttr`), so no `normalizeDeprecatedFields` pin is needed.
- **Spec delta**: `user-authentication` loses the SSO-only-mode conditionals; password login's super-admin-only policy and the credential-binding refusal become unconditional requirements.

## Capabilities

### Modified Capabilities

- `user-authentication`:
  - **Password Login**: the SSO-only conditional clause is replaced by the unconditional team policy — credential login accepts only the super administrator.
  - **SSO Login**: the "when SSO-only mode is configured" condition is removed; credential-based binding is refused outright (allowlist provisioning and bootstrap remain the only account-binding paths).
  - **SSO Discovery and Bind-Session Visibility**: the public SSO config no longer includes an only-mode field.

## Impact

- `panel/src/app/entity/setting.ts`: delete `ssoOnlyMode = false` (line ~136).
- `panel/src/app/routers/settings_router.ts`: delete the `ssoOnlyMode` write branch (line ~200).
- `panel/src/app/routers/login_router.ts`: delete the `ssoOnlyMode` rescue-gate block (lines ~25-42) — the super-admin-only refusal in `passport_service.login` covers it.
- `panel/src/app/routers/sso_router.ts`: replace the `ssoOnlyMode` conditional in `/bind` with an unconditional refusal using the same localized key `TXT_CODE_sso_only_bind_refused`.
- `panel/src/app/service/sso_service.ts`: `getPublicSsoConfig()` drops `onlyMode` (line ~224).
- `frontend/src/types/index.ts`: delete `ssoOnlyMode` from `SystemConfig` (~line 109).
- `frontend/src/services/apis/index.ts`: delete `onlyMode?` from `SsoPublicConfig` (~line 303).
- `frontend/src/widgets/Settings.vue`: delete the "SSO Only Mode" form item block (~lines 1192-1211).
- `frontend/src/widgets/LoginCard.vue`: merge the sso-only and SSO-first panels into one surface; the password form keeps the rescue warning and the NEED_SET_PASSWORD / 2FA handling from the sso-only variant (that variant is the superset — it must be the one that survives).
- Tests: `panel/src/app/__test__/login_need_setpassword.test.ts`, `login_only_mode_rescue.test.ts` (rewritten around the unconditional behavior), `sso_allowlist.test.ts`, `sso_config_route.test.ts`.
- i18n: delete `TXT_CODE_SSO_ONLY_MODE` and `TXT_CODE_SSO_ONLY_MODE_DESC` from all 12 locales. Keep `TXT_CODE_sso_only_bind_refused` (still used, now unconditionally) and all rescue-path keys.
- `daemon/`, `common/`: no references (verified by grep).
- Deployment note: production config already carries `ssoOnlyMode: true`; after upgrade the stale key in `config.json` is silently ignored and the pinned behavior matches what production already shows. No data migration.

## Assumptions

- The post-removal login page equals the current production rendering (SSO enabled + ssoOnlyMode=true): MiraiAccount button first, rescue link for the super administrator, no freely switchable password form. The SSO-first "switch to password" convenience (which assumed password login is broadly available) is retired with the toggle.
- `TXT_CODE_LOGIN_SWITCH_PASSWORD` / `TXT_CODE_LOGIN_BACK_MIRAI` / `TXT_CODE_LOGIN_PASSWORD_WARN_*` keys become unused once the SSO-first panel merges; they are deleted across locales in the same change (grep-verified before deletion).
- OpenSpec change `2026-12-13-reserved-users` is in flight and touches `user-authentication` too; it declares no SSO-only-mode deltas, so no conflict — this change lands independently.
