# Tasks

## 1. Entity and service foundation (panel)

- [x] 1.1 Add `reserved = false` to `panel/src/app/entity/user.ts` with a doc comment; handle `config.reserved != null` in `user_service.ts edit()` (boolean cast, same pattern as `open2FA`). Verify: `cd panel && npm run build`
- [x] 1.2 Add the reserved gate in `user_service.ts checkUser()` (throw before the 2FA and password branches) with a localized error key `TXT_CODE_reserved_login_refused`; add `activateReserved(uuid, sub)` (bindSso + edit reserved:false) to `user_service.ts`. Unit tests: reserved refuses password check, unreserved unaffected, activation binds and clears the flag, activation on an already-bound account does not re-bind. Verify: `cd panel && npm test`

## 2. Creation and editing surfaces (panel)

- [x] 2.1 `manage_user_router.ts` POST `/auth`: pass the `reserved` flag through to `register()`→`create()`; PUT `/auth` (user_overview_router.ts): accept the flag with the un-reserve credential rule from design D1 (refuse clearing when the stored hash is empty or the account has never had a real password) and localized key `TXT_CODE_reserved_unreserve_refused`. Unit tests: create reserved via admin, un-reserve refused without credentials, un-reserve allowed with credentials, set-reserve always allowed. Verify: `cd panel && npm test`
- [x] 2.2 API-key defense: reserved accounts yield no working API key resolution (one condition at the key lookup, per design D2). Unit test: a reserved account's stored key authenticates nothing. Verify: `cd panel && npm test`

## 3. SSO activation wiring (panel)

- [x] 3.1 Bootstrap branch (`sso_router.ts` ~:291): when the matched account is reserved and unbound → `activateReserved()` → login (fresh-install promotion logic unchanged). Unit test: bootstrap matching a reserved name activates instead of binding a squatted account. Verify: `cd panel && npm test`
- [x] 3.2 Allowlist branch (`sso_router.ts` ~:365): match condition becomes `!existUserName(name) || isReservedByName(name)`; on a reserved match, apply the allowlist preset via `edit()` (no `passWord`) then `activateReserved()` → login; operation log `sso_reserved_activation`. Unit tests: activation with preset, activation without preset keeps reserved permission, no second account created, allowlist-refused path unchanged. Verify: `cd panel && npm test`
- [x] 3.3 Credential bind (`/bind`): confirm the D2 gate covers it (integration-style unit test: pending subject + reserved credentials → refused). Verify: `cd panel && npm test`

## 4. Frontend surfaces (frontend)

- [x] 4.1 `UserList.vue`: reserved switch in add/edit dialogs, orange reserved tag beside the username column, reserved rows never show a working API-key copy action; new i18n keys (tag, refusal, activation-notice, editor label) across all 12 locales. Verify: `cd frontend && npm run type-check && npm test`

## 5. Documentation & full verification

- [x] 5.1 Full gate: `cd common && npm test && cd ../daemon && npm test && cd ../panel && npm test && cd ../frontend && npm test` (panel change touches shared entity consumed via alias; frontend renders the field); grep gate: no hardcoded Chinese added outside `languages/`. Verify: all suites green
- [ ] 5.2 Manual scenario walk on a dev instance: reserve `alice` → attempt password login (refused) → attempt `/bind` (refused) → MiraiAccount login as `alice` (activated, allowlist preset applied) → second login lands directly (bound subject). Verify: observed behavior matches every scenario in the two spec deltas

## Workflow follow-up

- After human review and implementation, run the testing gate and archive the change with `/openspec-archive-change`, which syncs the deltas into `openspec/specs/user-management/` and `openspec/specs/user-authentication/`.
- Verify the archived main specs contain the two new requirements and the two modified requirements with their scenarios.
