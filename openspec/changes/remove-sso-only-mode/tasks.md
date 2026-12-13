# Tasks

## 1. Panel: drop the toggle from config surfaces

- [x] 1.1 `panel/src/app/entity/setting.ts`: delete the `ssoOnlyMode = false` field and adjust the neighboring doc comment. Verify: `cd panel && npm run build`
- [x] 1.2 `panel/src/app/routers/settings_router.ts`: delete the `ssoOnlyMode` write branch (`if (config.ssoOnlyMode != null) ...`). Verify: `cd panel && npm run build`

## 2. Panel: pin the auth behavior

- [x] 2.1 `panel/src/app/routers/login_router.ts`: delete the `ssoOnlyMode` rescue-gate block (the `if (systemConfig?.ssoEnabled && systemConfig?.ssoOnlyMode) {...}` branch and its comment); confirm `isSuperAdmin` and `userSystem` imports are still needed by the remaining `NEED_SET_PASSWORD` branch, remove them if not. Verify: `cd panel && npm run build`
- [x] 2.2 `panel/src/app/routers/sso_router.ts` `/bind`: replace the conditional refusal with an unconditional `ctx.status = 403; ctx.body = $t("TXT_CODE_sso_only_bind_refused");` right after the SSO-enabled precheck; update the comment (binding is disabled outright; provisioning flows are allowlist/bootstrap). Verify: `cd panel && npm run build`
- [x] 2.3 `panel/src/app/service/sso_service.ts`: delete `onlyMode` from `getPublicSsoConfig()`. Unit tests: update `sso_config_route.test.ts` (public config no longer reports `onlyMode`, still reports `enabled` + `autoRedirect` and no secret), `sso_allowlist.test.ts` fixture cleanup. Verify: `cd panel && npm test`

## 3. Panel: rewrite the login tests around the unconditional policy

- [x] 3.1 `panel/src/app/__test__/login_only_mode_rescue.test.ts`: rename to reflect the policy (e.g. `login_super_admin_policy.test.ts`); drop `ssoOnlyMode` from the config fixture; keep/extend the real-route scenarios: super administrator logs in with credentials, non-super-admin refused regardless of password, refusal does not reveal account existence, `NEED_SET_PASSWORD` still reachable for the super administrator. Verify: `cd panel && npm test`
- [x] 3.2 `panel/src/app/__test__/login_need_setpassword.test.ts`: remove `ssoOnlyMode` from the fixture; behavior assertions unchanged. Verify: `cd panel && npm test`

## 4. Frontend: one login surface and settings cleanup

- [x] 4.1 `frontend/src/widgets/LoginCard.vue`: make the sso-only panel unconditional on `ssoInfo?.enabled` (drop the `&& ssoInfo?.onlyMode` half and the rescue-window comments); delete the SSO-first template branch entirely (`sso-first-container`, its generic warning, and its switch/back links); confirm the merged panel keeps `NEED_SET_PASSWORD` + 2FA handling; prune now-unused refs/styles (e.g. `sso-first-container` CSS). Verify: `cd frontend && npm run type-check`
- [x] 4.2 `frontend/src/widgets/Settings.vue`: delete the "SSO Only Mode" form item block (title, description, select). Verify: `cd frontend && npm run type-check`
- [x] 4.3 Types: `frontend/src/types/index.ts` delete `ssoOnlyMode`; `frontend/src/services/apis/index.ts` delete `onlyMode?` from `SsoPublicConfig` and update its doc comment. Verify: `cd frontend && npm run type-check && npm test`

## 5. i18n: key cleanup across all 12 locales

- [x] 5.1 Delete `TXT_CODE_SSO_ONLY_MODE` and `TXT_CODE_SSO_ONLY_MODE_DESC` from every `languages/*.json`; re-word `TXT_CODE_sso_only_bind_refused` in every locale to remove the "SSO-only mode is enabled" framing (English source first, then the other locales). Verify: `npm run sort-lang-keys` and grep zero residue for the deleted keys
- [x] 5.2 Grep `TXT_CODE_LOGIN_SWITCH_PASSWORD`, `TXT_CODE_LOGIN_BACK_MIRAI`, `TXT_CODE_LOGIN_PASSWORD_WARN_TITLE`, `TXT_CODE_LOGIN_PASSWORD_WARN_DESC` in `frontend/src`: delete the key from all locales only where no usage remains (expected: all four unused after 4.1; if any survives, keep it). Verify: grep gate

## 6. Full verification

- [x] 6.1 Full gate: `cd common && npm test && cd ../daemon && npm test && cd ../panel && npm test && cd ../frontend && npm test` plus `cd frontend && npm run lint`. Verify: all suites green; grep `ssoOnlyMode|onlyMode` across `panel/src`, `frontend/src`, `languages/` returns zero matches (excluding build artifacts)
- [x] 6.2 Manual scenario walk on a dev instance: login page shows the MiraiAccount button with the rescue link only; rescue login works for the super administrator (including empty-hash → set-password flow); a non-super-admin credential attempt is refused; `/api/auth/sso/config` returns `{ enabled, autoRedirect }` with no `onlyMode`; a pending bind attempt to `/api/auth/sso/bind` is refused with the re-worded error. Verify: observed behavior matches every scenario in the spec delta

## Workflow follow-up

- After human review and implementation, run the testing gate and archive the change with `/openspec-archive-change`, which syncs the deltas into `openspec/specs/user-authentication/`.
- Verify the archived main spec: Password Login states the unconditional super-admin-only policy, SSO Login states the unconditional credential-binding refusal, and SSO Discovery lists only `enabled` + `autoRedirect`.
