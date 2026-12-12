# Change: MiraiManager-Panel customization — branding, feature toggles, telemetry removal, update defaults

## Why

This deployment is a private fork of MCSManager operated by MiraiNebula-Studio. The upstream product ships with behaviors that do not fit a private deployment:

1. **Branding**: every externally visible name, logo, and version line says "MCSManager", pointing users at upstream websites, Discord, Patreon and issue trackers that do not belong to this fork.
2. **Telemetry**: the panel phones home (`statistics.mcsmanager.com` once per 24h; the legacy business-mode check) which a private panel must not do.
3. **Optional features forced on**: the template market (`script.mcsmanager.com/market.json`) and the Steam game-server quick-start flow are always present. The operator wants them disabled by default but available for other operators of this fork (configurable, not deleted).
4. **Update detection defaults**: the auto-update pipeline already supports custom primary/backup manifest sources (see `openspec/specs/auto-update/spec.md`), but the defaults still point at upstream GitHub/mcsmanager.com. A private fork must default to *no* external update source, with operator opt-in.
5. **Authorship**: the About page must credit the original authors (MCSManager) and state that this fork is developed by MiraiNebula-Studio. The Apache-2.0 LICENSE file stays untouched.

Additionally, three upstream issues and one hygiene PR are folded into this fork hardening pass (see "Upstream fixes adopted" below), because the fork is the delivery vehicle and these defects directly affect private operation.

## What Changes

### A. Branding — MiraiManager-Panel (version line follows upstream)

- Replace the user-visible product name **MCSManager → MiraiManager-Panel** in:
  - `frontend/index.html` `<title>` (line 15) and favicon swap;
  - frontend logo asset `frontend/src/assets/logo.png` → operator-provided Minecraft-style "MIRAIMANAGER" banner (2048×265 PNG), plus `frontend/public/favicon.ico`;
  - `frontend/src/widgets/LoginCard.vue` (line 233-234) login footer brand text;
  - `frontend/src/widgets/Settings.vue` About panel: product name, copyright line (`ApacheLicense` const, line 66) — **split into two lines: "Copyright … MCSManager" (original author attribution) and "Developed by MiraiNebula-Studio (fork of MCSManager)"**; external links (GitHub repo, Discord, docs, issues, Patreon) re-pointed to MiraiNebula-Studio or removed where no target exists;
  - `frontend/src/hooks/useHeaderMenus.ts` (line 87) header "GitHub" menu → MiraiNebula-Studio repo URL;
  - `panel/src/app/middleware/protocol.ts` (line 36) `X-Powered-By: MiraiManager-Panel`;
  - `panel/src/app.ts` (line 135) and `daemon/src/app.ts` (line 41) startup banners;
  - `panel/src/app/service/frontend_layout.ts` (line 68) default `pageTitle`;
  - `panel/src/app/service/passport_service.ts` (line 93) 2FA issuer → `MiraiManager-Panel`;
  - `daemon/src/const/index_html.ts` daemon landing page docs links;
  - `panel/package.json` `description`/`repository` and equivalent metadata in daemon/frontend/common/package.json (names stay `mcsmanager-*` npm scopes internally — no dependency rename; only display strings change);
  - i18n strings containing "MCSManager" in `languages/*.json` where they are user-visible brand mentions.
- **Version policy**: panel/daemon/frontend versions continue to follow upstream numbering (10.x / 4.x line) so fork operators can track upstream patch lineage. No version-bump scheme change.
- **Attribution**: the About page keeps the original MCSManager copyright notice and adds the fork developer line. `LICENSE` (Apache-2.0) is not modified.

### B. Telemetry removal

- Delete `panel/src/app/service/user_statistics.ts` and its import in `panel/src/app/index.ts` (removes the 24h `statistics.mcsmanager.com` beacon).
- Remove the business-mode check: `checkBusinessMode()` in `panel/src/app/version.ts`, its calls in `panel/src/app.ts` (line 142) and `panel/src/app/routers/settings_router.ts` (lines 319, 401), and the now-dead `REDEEM_PLATFORM_ADDR` constant; `systemConfig.businessMode` config field is retired (kept parsing-and-ignored or fully dropped — design decides; breaking-change note recorded).
- Frontend About/Patreon surfaces tied to business mode follow the branding change (link removal).

### C. Feature toggles — template market & Steam quick-start (default OFF)

- New `SystemConfig` fields `featureToggle.market` (default `false`) and `featureToggle.steam` (default `false`), editable in Settings (new "Feature toggles" section) and persisted via `settings_router.ts`.
- **Template market** when `featureToggle.market = false`:
  - backend: `panel/src/app/routers/instance_admin_router.ts:326`, `panel/src/app/routers/instance_operate_router.ts:592`, `panel/src/app/service/instance_service.ts:178` reject market-driven preset fetches with an explicit "market disabled" error;
  - frontend: `/market` route (config/router.ts:168), header menu entry (useHeaderMenus.ts:122-127), instance-list market button (InstanceList.vue:310-311,594) and market editor settings entry are hidden/disabled; the frontend learns the flags from the existing layout/config bootstrap payload.
- **Steam quick-start** when `featureToggle.steam = false`:
  - frontend: Steam tab hidden in `CmdAssistantDialog/index.vue`, Steam type option hidden in `CreateInstanceForm.vue`, Steam RCON config entry hidden in instance detail dialogs;
  - backend: Steam-type instance creation rejected with an explicit error (defense in depth — frontend hiding alone is not a boundary).
- When a toggle is `true`, behavior is identical to upstream. Removing the features entirely was explicitly rejected by the operator: other operators of this fork may need them.

### D. Auto-update defaults — opt-in, custom-source ready

- `SystemConfig.updateSourceUrl` and `updateSourceUrlFallback` (panel) and `Config.updateSourceUrl` / `updateSourceUrlFallback` (daemon) **default to empty strings** — update detection is disabled out of the box (the existing dual-empty disable semantics in `openspec/specs/auto-update/spec.md` already make this the opt-out path).
- The `version_adapter` migrations that rewrite a persisted legacy/official default URL are adjusted: they now migrate *old official defaults* to empty (disable) instead of to the official GitHub URL, unless the operator has set a custom value (custom values always win, unchanged behavior).
- Settings UI copy updated: fields describe "set your own manifest URL to enable updates; empty = disabled".
- A new explicit master switch is **not** added — the existing dual-empty disable plus copy clarification covers the requirement with less surface.

### E. Upstream fixes adopted (fork hardening)

- **#2380 (admin can delete self)**: `panel` user deletion must refuse deleting the acting admin themself and refuse deleting the last administrator account (explicit i18n error).
- **#2368 (file permissions)**: `panel/src/app/entity/structure.ts:28` writes all persisted JSON world-readable → write with mode 0o600 (and chmod-existing on save); daemon already protects its own config with 0o700 (`daemon/src/entity/config.ts:81`) — extend the same treatment to user apiKey/User JSON on panel side. The instance-directory 777 chmod (`daemon/src/service/docker_process_service.ts:188`) is **out of scope** (upstream acknowledges no safe replacement; Docker function depends on it).
- **#2400 (BigInt serialization crash)**: editing a server config file whose content contains BigInt values crashes JSON serialization in the config-file editor path — make the affected serialization BigInt-safe (stringify replacer or pre-conversion), covering the reported Velocity/endkind flow.
- **#2274 (du scan slows the machine)**: the periodic disk-usage scan in the daemon becomes operator-configurable (interval + enable flag in daemon `Config`, sensible slower default) so busy nodes can turn it down/off.
- **#2346 (manual config edits silently overwritten)**: daemon flushes `InstanceConfig/*.json` from memory on state changes; before overwriting, compare on-disk mtime/content against the in-memory baseline and, when an external modification is detected, skip the overwrite and log a WARN (disk wins; a reload API is a follow-up, not in scope).
- **PR #2444 hygiene**: stop tracking `.claude/settings.local.json` (gitignore it, `git rm --cached`, keep the file locally); the husky pre-commit hook from the upstream PR is adapted if the repo keeps husky.

### Non-goals

- No npm package-name renames (`mcsmanager-common` stays); no protocol/socket field renames.
- No removal of the market/Steam code paths — toggle-gated only.
- No new update master switch; no manifest schema change.
- Instance-directory 777 behavior unchanged.
- Upstream PR #2411 (docker bundle reinstall) is draft and unverified upstream — not adopted.

## Capabilities

### New Capabilities

- `panel-branding`: externally visible product identity (frontend shell, backend headers/banners, About page attribution) is fork-controlled.
- `feature-toggles`: operator-gated optional features (template market, Steam quick-start) with default-off and explicit backend rejection.

### Modified Capabilities

- `auto-update`: default update sources become empty (disabled by default); legacy-default migration now disables rather than re-pointing at official URLs; custom operator URLs win unchanged.
- `user-management`: administrator self-deletion and last-admin deletion are refused.
- `file-management`: persisted panel JSON (user data incl. apiKey) is written with 0o600 permissions.
- `instance-management`: disk-usage scan is operator-tunable; `InstanceConfig` flush detects external modification and defers to disk with a WARN.
- (config-file editing BigInt crash is a defect fix without a standing spec — covered by tasks and tests, no delta section.)

## Impact

- **panel**: `src/app/entity/setting.ts` (featureToggle fields, updateSource defaults), `src/app/routers/settings_router.ts` (toggle persistence, businessMode cleanup), `src/app/index.ts`, `src/app/version.ts`, `src/app/app.ts`? (banner), `src/app/middleware/protocol.ts`, `src/app/service/frontend_layout.ts`, `src/app/service/passport_service.ts`, `src/app/service/user_service.ts` / user deletion route (#2380), `src/app/entity/structure.ts` (0o600), `src/app/routers/instance_admin_router.ts`, `src/app/routers/instance_operate_router.ts`, `src/app/service/instance_service.ts` (market gating), package.json metadata.
- **daemon**: `src/app.ts` (banner), `src/entity/config.ts` (du-scan fields, updateSource defaults), `src/service/system_visual_data.ts` / disk scan implementation (interval+enable), `src/entity/instance/instance.ts` or persistence layer (mtime check on flush), `src/const/index_html.ts`, package.json metadata.
- **frontend**: `index.html`, `public/favicon.ico`, `src/assets/logo.png`, `src/widgets/LoginCard.vue`, `src/widgets/Settings.vue` (About, feature toggles section, update copy), `src/hooks/useHeaderMenus.ts`, `src/config/router.ts`, `src/widgets/InstanceList.vue`, `src/components/fc/CmdAssistantDialog/index.vue`, `src/widgets/setupApp/CreateInstanceForm.vue`, market entry guards, config bootstrap typing (`src/types/index.ts`).
- **languages/*.json**: brand strings, new toggle labels/errors, #2380 error copy, across all 12 locales.
- **repo hygiene**: `.gitignore` + `git rm --cached .claude/settings.local.json`.
- **Tests**: panel/daemon/frontend/common vitest suites; new tests for toggles, deletion guards, 0o600 writes, du-scan config, mtime-conflict flush, BigInt-safe config editor, branding assertions (title/header/About).
- **Docs**: `docs/auto-update.md` default-source section; README fork note (attribution + MiraiNebula-Studio development statement) added in the same pass.
