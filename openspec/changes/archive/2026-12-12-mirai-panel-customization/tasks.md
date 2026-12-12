# Tasks

## 1. Telemetry removal (panel)

- [x] 1.1 Delete `panel/src/app/service/user_statistics.ts` and remove its import at `panel/src/app/index.ts:6`. Remove `checkBusinessMode` from `panel/src/app/version.ts` (lines 74-98 incl. its setInterval), its call sites `panel/src/app.ts:142` and `panel/src/app/routers/settings_router.ts:319,401`, and the `REDEEM_PLATFORM_ADDR` constant. Pin `SystemConfig.businessMode = false` (ignore persisted value; keep the property for one release). Verify: `cd panel && npm test`
- [x] 1.2 Extend `panel/src/__test__/system_config_default.test.ts`: saved `businessMode: true` loads as `false` (parsed-but-ignored). Grep gate: `grep -r "statistics.mcsmanager" panel/src` returns nothing. Verify: `cd panel && npm test`

## 2. Feature toggles (panel backend)

- [x] 2.1 Add `featureToggle = { market: false, steam: false }` to `SystemConfig` (`panel/src/app/entity/setting.ts`), persist with Boolean validation in `panel/src/app/routers/settings_router.ts` (same guard style as neighboring fields). Verify: `cd panel && npm test`
- [x] 2.2 Gate the three market preset sites with an explicit localized error: `panel/src/app/routers/instance_admin_router.ts:326`, `panel/src/app/routers/instance_operate_router.ts:592`, `panel/src/app/service/instance_service.ts:178` — early-return `TXT_CODE_feature_market_disabled` when `!systemConfig.featureToggle.market`, before any network access to `presetPackAddr`. Verify: `cd panel && npm test`
- [x] 2.3 Gate Steam instance creation at the panel-side creation choke point: reject types with prefix `steam/` (`steam/universal`, `steam/terraria`) with `TXT_CODE_feature_steam_disabled` when `!systemConfig.featureToggle.steam`. Unit tests: toggles default false, market rejected/enabled, steam rejected/enabled. Verify: `cd panel && npm test`

## 3. Update-source defaults (panel + daemon)

- [x] 3.1 Set `DEFAULT_UPDATE_SOURCE_URL` and `LEGACY_DEFAULT_UPDATE_SOURCE_URL` to `""` in `panel/src/app/entity/setting.ts`. Rework `panel/src/app/service/version_adapter.ts` migration: persisted primary exactly equal to either old official URL → rewrite to `""`; custom URLs untouched. Update `panel/src/__test__/system_config_default.test.ts` (new default empty, old-default upgrade → empty, custom preserved, both-empty preserved). Verify: `cd panel && npm test`
- [x] 3.2 Mirror in daemon: `daemon/src/entity/config.ts` constants to `""`, `daemon/src/service/version_adapter.ts` migration same semantics, `daemon/src/entity/__test__/config.test.ts` same four cases. Verify: `cd daemon && npm test`
- [x] 3.3 Update `docs/auto-update.md` default-source sections and the settings copy keys (`TXT_CODE_AUTOUPDATE_WEB_SOURCE_DESC` etc.) in all `languages/*.json`: "empty = update detection disabled; set your own manifest URL to enable". Verify: `cd frontend && npm test` (copy renders in Settings tests)

## 4. Branding (frontend + panel + daemon)

- [x] 4.1 Replace `frontend/src/assets/logo.png` with the operator banner (`C:\Users\Wuchang325\Downloads\miraimanager.png`, 2048×265) and generate `frontend/public/favicon.ico` (32/16 crops via Pillow). `frontend/index.html:15` title → "MiraiManager Panel". Verify: visual check + `cd frontend && npm run build`
- [x] 4.2 `frontend/src/widgets/Settings.vue` About panel: split copyright into original MCSManager notice + "Developed by MiraiNebula-Studio (fork of MCSManager)"; remove Discord/Patreon links; re-point repo/issues links to `https://github.com/MiraiNebula-Studio/MCSManager`. Update `frontend/src/widgets/LoginCard.vue:233-234` brand text and `frontend/src/hooks/useHeaderMenus.ts:87` URL. Verify: `cd frontend && npm test && npm run lint`
- [x] 4.3 Server-side identity: `panel/src/app/middleware/protocol.ts:36` `X-Powered-By: MiraiManager-Panel`; `panel/src/app.ts:135` + `daemon/src/app.ts:41` banners with attribution line; `panel/src/app/service/frontend_layout.ts:68` default pageTitle; `panel/src/app/service/passport_service.ts:93` 2FA issuer; `daemon/src/const/index_html.ts` title/links neutralized; `mod_manager_service.ts` User-Agent → MiraiManager-Panel; `panel/package.json` description/repository metadata. Leave `IframeBox/config.ts` `app: "MCSManager"` protocol discriminator untouched. Verify: `cd panel && npm test`, `cd daemon && npm test`
- [x] 4.4 i18n brand sweep: user-visible "MCSManager" strings in `languages/*.json` → MiraiManager-Panel (keep attribution strings mentioning MCSManager where intentional); add toggle/error keys used by tasks 2 and 5 across all 12 locales (English copy for non-CN/EN). Verify: `cd frontend && npm test`

## 5. Frontend gating UI

- [x] 5.1 Add `frontend/src/hooks/useFeatureToggle.ts` reading bootstrapped system config; extend `frontend/src/types/index.ts` system-config interface with `featureToggle`. Verify: `cd frontend && npm run type-check`
- [x] 5.2 Gate UI entries: `/market` route renders disabled placeholder (`frontend/src/config/router.ts:168`), header menu filtered (`useHeaderMenus.ts:122-127`), instance-list button `v-if` (`InstanceList.vue:310,594`), settings market editor entry, Steam tab in `CmdAssistantDialog/index.vue`, Steam type in `CreateInstanceForm.vue`, Steam RCON entry in instance detail. Tests: toggle off hides entries; toggle on restores. Verify: `cd frontend && npm test && npm run lint`

## 6. Upstream fix #2380 — admin deletion guards (panel)

- [x] 6.1 In the admin user-deletion route: reject acting-admin self-deletion, then reject deletion sets that would zero the administrator count; localized errors `TXT_CODE_user_delete_self_forbidden`, `TXT_CODE_user_last_admin_forbidden`. Unit tests: self rejected, last-admin rejected, mixed set with ≥2 admins succeeds, normal deletion unchanged. Verify: `cd panel && npm test`

## 7. Upstream fix #2368 — persisted file permissions (panel + common)

- [x] 7.1 `panel/src/app/entity/structure.ts:28`: `writeFileSync(..., { encoding: "utf-8", mode: 0o600 })` + `fs.chmodSync(filename, 0o600)` after write (tightens legacy 0o644). `common/src/system_storage.ts` atomic tmp-file gains mode 0o600 before rename. Tests: new file 0o600, legacy file tightened (POSIX-guarded assertions; skip on win32). Verify: `cd panel && npm test`, `cd common && npm test`

## 8. Upstream fix #2400 — BigInt-safe config editor (frontend or panel, pin at apply)

- [x] 8.1 Reproduce the Velocity/endkind BigInt crash against the config-file editor path; add a `safeStringify` (bigint → string replacer) at the serialization choke point without altering non-BigInt output. Unit test: BigInt-containing structure round-trips without crash. Verify: suite of the module owning the fix + `cd frontend && npm test`

## 9. Upstream fix #2274 — disk-scan tuning (daemon)

- [x] 9.1 Pin the fixed-interval du scan module; add `diskScan = { enabled: true, intervalMinutes: <≥2× current> }` to `daemon/src/entity/config.ts`; scheduler honors enable flag (cleared at boot when off) and interval. Tests: disabled stops scheduling, custom interval used, default enabled. Verify: `cd daemon && npm test`

## 10. Upstream fix #2346 — config flush external-edit guard (daemon)

- [x] 10.1 Add mtime+size baseline per instance config; before `InstanceConfig/<uuid>.json` flush: match → write + refresh baseline; mismatch → skip write + `logger.warn` (uuid + path). Refresh baseline on every daemon-owned write (panel-driven edits included). Tests: external edit survives flush with WARN, normal flush unchanged, panel-edit then flush doesn't trip guard. Verify: `cd daemon && npm test`

## 11. PR #2444 hygiene

- [x] 11.1 `.gitignore` += `.claude/settings.local.json`; `git rm --cached .claude/settings.local.json` (keep local file). Verify: `git status` clean after local edit of the file; `cd panel && npm test` (suite smoke, no code change)

## 12. Dependency upgrades (security set)

- [x] 12.1 Apply security-class bumps by editing manifests per workspace: engine.io/socket.io (common, panel, daemon), cross-spawn (daemon, panel, frontend), tar (daemon), follow-redirects (daemon, panel). Include terser/vite/vitest/glob/archiver/eslint/fast-uri bumps only where all suites pass without code changes; otherwise defer and record. Run `npm install` per touched workspace. Verify: `cd common && npm test`, `cd daemon && npm test`, `cd panel && npm test`, `cd frontend && npm test`

## 13. Full verification

- [x] 13.1 Run the complete four-module loop per the `mcsmanager-test` skill: common → daemon → panel → frontend unit suites + backend integration suite (`npm run test:integration`). Grep gates: no `statistics.mcsmanager` in panel/src; `MCSManager` hits in frontend/src limited to allowed list (IframeBox discriminator, attribution strings); `X-Powered-By` value asserted in a panel test. Verify: all suites green; record any遗留项 explicitly.
