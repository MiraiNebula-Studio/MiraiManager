# Design: MiraiManager-Panel customization

## Context

Private fork operated by MiraiNebula-Studio. Upstream is MCSManager (Apache-2.0). The fork tracks upstream `master` (currently at `4dd1cfa8`, zero commits behind). Four subprojects: `panel` (Koa), `daemon` (worker), `frontend` (Vue 3), `common` (source-aliased). All work flows through OpenSpec; the mandatory testing gate applies per module.

Decisions fixed with the operator before this design:

- Brand spelling: **MiraiManager-Panel** (typo corrected from "Panal").
- Logo: operator-provided `C:\Users\Wuchang325\Downloads\miraimanager.png` (2048×265 Minecraft stone-style banner, black background with reflection) → becomes `frontend/src/assets/logo.png`; favicon generated from the wordmark.
- Version line: **follow upstream numbering** — no fork version scheme.
- Issue scope: #2380, #2368 (file-permission half only), #2400, #2274, #2346.
- PR scope: security dependabot set + #2444 hygiene.

## A. Branding

### D1. Display-name substitution, not package rename

Only display strings change. npm names (`mcsmanager-common`), internal identifiers, socket events, config keys and DB-ish paths stay. Rationale: dependency graphs, lockfiles, alias config and the `common` alias mechanism reference the npm name; renaming buys nothing user-visible and risks breaking the build. The substitution is done by hand over the enumerated inventory (proposal §A), not a blanket `sed` — code identifiers containing "mcsmanager" (e.g. `{mcsm_workspace}` placeholder, `githubyumao` image names in docs) must not be touched.

### D2. About page dual attribution

`frontend/src/widgets/Settings.vue` `ApacheLicense` const (line 66) becomes two lines:

```
Copyright 2026 MCSManager
Developed by MiraiNebula-Studio (fork of MCSManager). Apache-2.0.
```

External-link card (`Settings.vue:216-239`) loses Discord/Patreon (no fork targets) and re-points repo/docs/issues to MiraiNebula-Studio placeholders (`https://github.com/MiraiNebula-Studio/MCSManager` and `/issues`, docs URL only if the operator later hosts one — placeholders are acceptable and recorded as遗留项). `useHeaderMenus.ts:87` gets the same repo URL. The i18n keys holding these strings are edited in all locales; untranslated locales get English copy rather than stale upstream text.

### D3. Assets

`miraimanager.png` (2048×265) replaces `frontend/src/assets/logo.png` directly — the header renders it at `height: 18px` (`AppHeader.vue:51`) and the sidebar at its own size, both width-auto, so the wide banner scales down cleanly. The PNG keeps its black background: acceptable on both light/dark themes per the operator's screenshot review (dark-themed stone letters with reflection; verified visually). Favicon: generated 32×32 + 16×16 ICO crop centered on the wordmark's "M" glyph block using Pillow (bundled dependency), written to `frontend/public/favicon.ico`. `index.html:15` title → `MiraiManager Panel`; daemon landing page (`daemon/src/const/index_html.ts`) gets the same title treatment and drops upstream docs links in favor of a neutral "contact your administrator" line (the page is shown to daemon-key visitors; upstream docs links mislead there).

### D4. Server-side identity strings

- `X-Powered-By` (`panel/src/app/middleware/protocol.ts:36`) → `MiraiManager-Panel`. The header is informative only; no client logic reads it.
- Startup banners (`panel/src/app.ts:135`, `daemon/src/app.ts:41`) → MiraiManager-Panel + keep the Apache-2.0 second line and add the MiraiNebula-Studio attribution line (banner is a natural attribution surface).
- `frontend_layout.ts:68` default `pageTitle` → `MiraiManager Panel` (existing deployments that already persisted a layout keep their stored value — the adapter only fills absent fields; acceptable and desired).
- 2FA issuer (`passport_service.ts:93`) → `MiraiManager-Panel`. Authenticator apps re-render the issuer label on next scan; existing TOTP secrets are unaffected (issuer is display-only in the otpauth URI).
- `IframeBox/config.ts` `app: "MCSManager"` is a *protocol* discriminator for the embedded-app postMessage contract, not user-facing — it stays (changing it breaks the desktop-app embedding handshake).
- `mod_manager_service.ts` User-Agent stays `MCSManager`? No — upstream APIs (Modrinth/Spiget) do not require a specific UA; changing it to `MiraiManager-Panel` is safe and honest. Change it.

## B. Telemetry removal

### D5. Delete, don't toggle

`user_statistics.ts` is deleted outright with its `panel/src/app/index.ts` import — a toggle for telemetry invites accidental re-enable and has no legitimate operator use in a private panel. `checkBusinessMode` (`version.ts:74-98`) plus its three call sites (`app.ts:142`, `settings_router.ts:319,401`) are removed; `REDEEM_PLATFORM_ADDR` dies with it. `systemConfig.businessMode` field: **keep the property on `SystemConfig` but hard-pin to `false`** and stop reading it from saved config (one-release parsed-but-ignored), so existing config files don't break the strict parser while nothing ever turns it on. `login_router.ts:93` sends `businessMode` to the frontend login page — the field stays `false`, frontend keeps rendering the non-commercial layout. The exchange/redeem routes (`exchange_service.ts`, redeem endpoints) are upstream features gated by businessMode=false; they become dead code but are **not** removed in this pass (scope control; removal can be a follow-up change).

### D6. Verification of "no telemetry"

Test-level: panel unit test asserting `user_statistics` module is absent from the built import graph is impractical — instead assert via grep in tasks (grep for `statistics.mcsmanager` across `panel/src` returns nothing) plus a runtime smoke after apply (panel boots, no outbound connection to that host in logs). The existing `system_config_default.test.ts` gains a `businessMode` pinned-false case.

## C. Feature toggles

### D7. Config shape and propagation

`SystemConfig` gains nested object:

```ts
featureToggle = {
  market: false,
  steam: false
};
```

Class-default shape keeps old config files working (loader merges class defaults with persisted JSON, same pattern as `updateSourceUrlFallback`). `settings_router.ts` persists the nested fields with type validation (Boolean coercion, same `!= null` guard style as neighbors). Frontend receives toggles through the existing `GET /api/overview/system/config`-style bootstrap the layout already uses (`frontend/src/types/index.ts` system-config interface gains `featureToggle`). **Key choice**: nested `featureToggle.{market,steam}` over flat booleans — one namespace, self-documenting, room for future toggles.

### D8. Frontend gating mechanics

A small module `frontend/src/hooks/useFeatureToggle.ts` reads the bootstrapped system config (the frontend already fetches system config for layout; reuse that store rather than a new fetch). Consumers:

- `config/router.ts:168` `/market` route: keep the route registered (deep links should 404-gracefully or redirect, not crash) but render a "feature disabled" placeholder when the toggle is off — cheaper than dynamic route surgery and keeps the router table static.
- `useHeaderMenus.ts` market menu entry: filtered out when off.
- `InstanceList.vue:310,594` market button: `v-if` on toggle.
- `Settings.vue` market editor entry: `v-if` on toggle.
- `CmdAssistantDialog/index.vue`: Steam tab filtered from the tab list when off.
- `CreateInstanceForm.vue`: Steam type omitted from the type map when off.
- Instance-detail Steam RCON entry: `v-if` on toggle.

The toggle is a *preference*, not security: backend is the boundary.

### D9. Backend gating

- Market: the three preset-fetch sites (`instance_admin_router.ts:326`, `instance_operate_router.ts:592`, `instance_service.ts:178`) each early-return `new ApiError`-style localized error `TXT_CODE_feature_market_disabled` when `!systemConfig.featureToggle.market`. Guard placed at the top of each handler — no network request to `presetPackAddr` is possible when off.
- Steam: instance creation path checks the requested `config.type` against the Steam type prefixes (`steam/`) when `!featureToggle.steam` and rejects with `TXT_CODE_feature_steam_disabled`. Placement: the panel-side instance creation service (single choke point where the daemon `Instance_config` is assembled), so both admin and quick-start flows are covered.

Both errors are admin-actionable copy ("enable it in Settings → Feature toggles").

## D. Auto-update defaults

### D10. Empty defaults + migration rewrite

`DEFAULT_UPDATE_SOURCE_URL` / `LEGACY_DEFAULT_UPDATE_SOURCE_URL` constants become `""` in both `panel/src/app/entity/setting.ts` and `daemon/src/entity/config.ts`. The `version_adapter` migration logic changes meaning: previously "persisted primary equal to legacy official URL → rewrite to GitHub default"; now "persisted primary equal to either old official URL → rewrite to `""` (disabled)". Operator-custom URLs (anything not exactly the two old official constants) are untouched — preserves the "custom source wins" contract and is the mechanism for the operator's own manifest later. Tests in `system_config_default.test.ts` and `daemon config.test.ts` flip accordingly (new default = empty, old-default upgrade → empty, custom preserved, both-empty preserved). The dual-empty disable semantics and candidate-list resolution from the existing auto-update spec are unchanged. Settings copy: the source-field description strings in all locales get "empty = update detection disabled" phrasing (keys already exist from the fallback change — text-only edit).

### D11. No master switch

The operator asked for "更新检测可自定义开启". Dual-empty already *is* the switch (documented in `docs/auto-update.md`); adding a third boolean re-implements it with a third state space (switch on + both empty = nonsense). Copy clarification + empty defaults satisfy the requirement; decision recorded for review.

## E. Upstream fixes

### D12. #2380 deletion guards

Deletion entry point: the admin user-deletion route in `panel` (bulk by uuid list). Guards added at the top of the handler before any mutation:
1. `uuids.includes(session.uuid)` → reject `TXT_CODE_user_delete_self_forbidden`.
2. After excluding self, count remaining admins among the deletion set vs total admin count; if deletion would zero out admins → reject `TXT_CODE_user_last_admin_forbidden`.
Guard order: self-check first (clearer error), then last-admin check over the effective set. Unit tests cover both plus the unchanged happy path.

### D13. #2368 file permissions (panel half only)

`common`-side `StorageSubsystem` (atomic tmp+rename) and panel `structure.ts:28` `writeFileSync` gain mode 0o600:
- `writeFileSync(filename, data, { encoding: "utf-8", mode: 0o600 })` — mode applies at creation; existing 0o644 files are tightened with a `fs.chmodSync(filename, 0o600)` after write (idempotent, cheap).
- The atomic tmp-file in `common/src/system_storage.ts` gets the same mode before rename.
- Daemon-side: `daemon/src/entity/config.ts:81` already chmods global.json to 0o700 — audit whether User-equivalent daemon JSON (none — daemon stores no user records) needs more; no change beyond confirming.
- Windows note: mode bits are POSIX-only; on Windows the calls are no-ops (Node ignores mode on win32 write except read-only bit) — tests assert on POSIX paths only (CI runs Linux; local Windows tests skip the mode assertion via `process.platform` guard).
- The 777 instance-dir chmod (`docker_process_service.ts:188`) and download 777 (`download.ts:26`) are explicitly **out of scope** (Docker function depends on it; upstream confirmed no replacement).

### D14. #2400 BigInt-safe config editor

Root cause hypothesis (verify at apply): the config-file editor path JSON-stringifies file content where a parsed value (or a daemon-returned structure) contains BigInt. Fix at the serialization choke point: a `safeStringify` helper (replacer converting `typeof v === "bigint"` → `v.toString()`) applied where the editor content is serialized for response/echo. Locate precisely during apply by reproducing with a Velocity/endkind-style file; the fix must not alter non-BigInt content byte-for-byte. Test: unit test feeding a BigInt-containing structure through the editor serialization path.

### D15. #2274 disk-scan tuning

Locate the fixed-interval du scan in daemon (system_visual_data / disk metrics path — pin exact module at apply). `Config` gains:

```ts
diskScan = {
  enabled: true,
  intervalMinutes: 30   // legacy fixed value becomes the floor; operator may raise
};
```

Default enabled=true with a slower default than current fixed schedule (current value pinned from source at apply; pick default ≥ 2× current to honor "slower by default" while keeping dashboard freshness acceptable). Disabled → clearInterval at boot and skip scheduling. Instance terminal and file management are independent paths — verified by existing suites.

### D16. #2346 external-edit detection on config flush

`InstanceConfig` flush path: before writing, stat the target file; compare `(mtimeMs, size)` against the baseline captured when the daemon last read/persisted that file (baseline stored alongside the in-memory instance config object). Match → normal write + baseline refresh. Mismatch → skip write, `logger.warn` with instance uuid and path, keep memory state (per the operator decision: disk wins for the file, memory stays for runtime; next daemon restart reconciles from disk). Rationale for mtime+size over full-content hash: cheap, no read of potentially large files on every flush; the failure mode (external edit preserving both mtime and size exactly) is negligible for a guard whose alternative today is silent loss. Caveat recorded: a *panel-initiated* config change also rewrites the file and must refresh the baseline in the same code path — otherwise normal panel edits would trip the guard; the baseline update point is the daemon's own successful write, which covers both panel-driven and daemon-driven changes.

### D17. PR #2444 hygiene

`.gitignore` += `.claude/settings.local.json`; `git rm --cached .claude/settings.local.json` (local file preserved). The upstream PR also adds a secrets-scan workflow + husky hook — adopt only the gitignore+rm here (repo has no husky setup for it; the scan workflow targets upstream's public-repo threat model). Upstream PR branch can be cherry-picked for the gitignore lines; doing it by hand is simpler than merging a PR that touches workflows we're not adopting.

## F. PR / dependency adoption

Security-class dependabot PRs (engine.io/socket.io in common/panel/daemon, cross-spawn in daemon/panel/frontend, tar in daemon, follow-redirects in daemon/panel) are merged branch-style: apply the version bumps per package-lock, run the four module suites, commit as one dependency-upgrade commit. Non-security bumps (terser/vite/vitest/glob/archiver/eslint/fast-uri) are included only if suites stay green without code changes; otherwise deferred and recorded as遗留项. Each dependabot PR is a lockfile+package.json diff — apply by editing the manifests directly and running `npm install` per workspace rather than fetching 15 remote branches.

## Risks

- **R1 Blanket rename hazards** — mitigated by D1 inventory-only substitution; grep gates in tasks (`grep -r "MCSManager" frontend/src` only surfaces allowed hits: IframeBox protocol discriminator, LICENSE references in attribution text).
- **R2 Toggle leaks** — frontend hiding is UX, not boundary; D9 backend guards are the enforcement; both tested.
- **R3 Migration wipes custom sources?** — D10 migration matches *exact* old official URLs only; custom URLs untouched; covered by tests.
- **R4 Permission change breaks atomic write on Windows dev machines** — mode args are ignored on win32; POSIX-only assertions in tests; CI (Linux) is authoritative.
- **R5 mtime guard false-positives** — D16 baseline refresh at every daemon-owned write; documented caveat; WARN is non-fatal.
- **R6 i18n fan-out** — 12 locales × ~10 new keys; English fallback copy for non-CN/EN locales is acceptable and recorded.

## Migration/Compatibility

- Existing config files: no breakage (class-default merge pattern; `businessMode` parsed-but-ignored; old official update-source URLs migrate to empty).
- Existing layouts: persisted pageTitle wins over new default (acceptable).
- Upstream tracking: fork stays mergeable — all changes are additive config fields, display strings, guards, and new modules; conflicts on future upstream merges are expected only in the exact files touched (banner lines, Settings.vue, settings_router.ts) and are manageable.

## Testing gate

Every task ends with its module suite (`cd <module> && npm test`); frontend TS-type changes run `npm run type-check` before lint/test; the full four-suite loop runs at the end (common → daemon → panel → frontend) plus integration suite per AGENTS.md §10.
