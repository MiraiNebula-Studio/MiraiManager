# Design

## Context

The panel's SSO integration treats the panel-side username as the join key for three flows (verified in source, 2026-12-13 tree):

- Bootstrap (`sso_router.ts:291-306`): `existUserName(preferred_username)` → bind the subject to that account (and promote to super admin on a fresh install).
- Allowlist provisioning (`sso_router.ts:355-382`): match `preferred_username` against `ssoAllowlist` entries → provision only when `!existUserName(entry.userName)`; an existing account of the same name silently suppresses provisioning and falls through to the bind flow.
- Credential binding (`sso_router.ts:487-494`): the pending subject binds to the account matching the submitted username/password.

All account creation happens through `userSystem.create()` (`user_service.ts:26`), which is reached by: administrator POST `/api/auth` (via `register()`, `passport_service.ts:127`), the first-run installer, the exchange path, and the allowlist branch. There is no public self-registration. `checkUser` (`user_service.ts:132`) is the single credential gate for both password login and the SSO bind flow, making it the one place a "refuse login while reserved" guard covers every password path.

`User.ssoBound`/`User.ssoSub` already exist; `bindSso()` (`user_service.ts:256`) sets both and persists. The allowlist entry shape (`setting.ts:159-166`) carries `userName`, `permission`, optional `permissionPoints`, `instances`, `nodes`.

## Goals / Non-Goals

**Goals**

- One flag, `reserved`, that turns an account into a name placeholder with zero login capability until the matching MiraiAccount subject arrives.
- Activation in exactly one place per SSO flow, reusing `bindSso()` — no parallel binding machinery.
- Allowlist presets applied at activation so reserved and allowlisted names stay one concept for operators ("this name belongs to this teammate").

**Non-Goals**

- Public self-registration (does not exist and stays absent).
- Case-insensitive or normalized username matching (the allowlist compares exactly today; activation keeps that behavior — recorded as an explicit assumption in the proposal).
- Any daemon-side change (accounts are panel-only).
- Scheduled expiry of reservations (an operator deletes the placeholder when they no longer want the name held).

## Decisions

### D1 — `reserved` as a persisted boolean on the User entity

`User.reserved = false` in `panel/src/app/entity/user.ts`. Absent on legacy rows → `undefined`, which is falsy everywhere the flag is read, so no data migration is needed. `edit()` handles it like the other booleans (`config.reserved != null → Boolean(...)`), which means the admin editor can both reserve and un-reserve an account.

Why not a separate reservation registry keyed by name: the protection we need is exactly "this username is taken by an account that cannot log in" — that is a property of the account record itself. A side table would need sync rules against rename/delete and would not appear in the user list for free.

Un-reserving rules: clearing the flag on an account without credentials is a footgun (it would enable password login against a placeholder hash). The editor therefore allows un-reserving only when the account has a real password set (the row round-trips `passWord` as empty for the mask; the server checks the stored hash — an empty stored hash or the machine-generated throwaway pattern blocks un-reserve with a localized error). Reserving is always allowed.

### D2 — The login gate lives in `checkUser`, not the login route

`checkUser` throws for reserved accounts before comparing passwords. This covers password login (`login_router.ts`) and credential binding (`sso_router.ts` `/bind`) with one guard, and it cannot be bypassed by future routes that reuse `checkUser`. The API-key path is covered separately: `getUserPermission`-style key resolution skips reserved accounts (a reserved account's key, if any, is treated as absent — though the editor never exposes key generation for reserved accounts, defense in depth costs one condition).

2FA interplay: the reserved check runs before the 2FA branch so a reserved account cannot even be probed for TOTP existence.

### D3 — Activation hooks the three SSO resolution points, each one line of policy

At each point where an unbound subject resolves to an account by `preferred_username` / submitted username:

1. **Bootstrap** (`sso_router.ts:291`): if the matching account is reserved → `activateReserved()` → bind → login (existing fresh-install promotion logic still applies to the activated account, since activation is part of the same fresh-install path).
2. **Allowlist provisioning** (`sso_router.ts:365`): the match branch currently requires `!existUserName(entry.userName)`; it becomes `!existUserName(...) || isReservedByName(entry.userName)`. When the name belongs to a reserved account, activation replaces creation: apply the allowlist preset (permission/points/instances/nodes) via the existing `edit()` call, then `bindSso` → login. No second account is ever created for a name that already exists as reserved.
3. **Credential bind** (`/bind`, `sso_router.ts:487`): `checkUser` already refused reserved accounts (D2), so a reserved name cannot be bound by password — the subject must go through SSO resolution instead.

`activateReserved(user, sub)`: `bindSso(user.uuid, sub)` then `edit(uuid, { reserved: false })` — two existing writes, no new storage shape. Operation log records `login_method: "sso_reserved_activation"`.

Ordering with the already-bound check: activation only applies when the incoming subject is unbound AND the target account is reserved AND unbound. An SSO-bound reserved account (operator pre-bound manually before flipping the flag) falls through to the existing "already bound to another subject" refusal rather than re-binding.

### D4 — Allowlist preset application at activation is `edit()`, not `create()`

The provisioning branch already builds a full config object; for activation we pass the same object minus `passWord` to `edit()` so the reserved account inherits the preset without touching its stored hash. If the name has no allowlist entry, activation applies nothing beyond bind + un-reserve (the permission the administrator chose at reservation time stands).

### D5 — Frontend: flag in the editor, tag in the list, nothing else

`UserList.vue` gains a reserved switch in both add and edit modes, a bordered tag (`color: "orange"`) beside the username column, and localized strings. The list endpoint already returns whole rows, so no payload change is needed beyond the field itself. The ssoBound tag stays as-is (a reserved account is never SSO-bound in practice; if it shows both, the operator reserved after binding — displayed honestly rather than special-cased away).

## Risks / Trade-offs

- `[low]` A reserved account blocks allowlist provisioning until activation — intended; the allowlist entry is still required to apply a preset, and without one the account activates with its reserved permission.
- `[low]` `preferred_username` collisions between two IdP users cannot be resolved by the panel — unchanged from the existing allowlist design; the IdP is the team's and usernames are unique there.
- `[medium]` Un-reserving an account with a weak/throwaway password re-enables password login against it — mitigated by the D1 rule (un-reserve requires a real stored password) plus the existing password policy on any editor-set password.
- `[low]` Bootstrap promotion of a reserved account: if the fresh-install bootstrap matches a reserved name, that account becomes super admin — this is the operator's own reservation for the intended admin, and the bootstrap flow's existing gates (no other super admin exists) still apply.

## Migration Plan

No data migration: legacy rows read `reserved === undefined` → falsy → behave exactly as today. The first operator action (reserving a name) is additive. Rollback is reverting the flag reads/writes; reserved rows remain inert normal-ish accounts with an extra boolean.

## Open Questions

(none — the reserved concept, activation-on-first-MiraiAccount-login, and preset application were confirmed with the user; the un-reserve credential rule (D1) follows from the "reserved accounts cannot log in" invariant and is flagged for review in the proposal's assumptions rather than re-asked.)
