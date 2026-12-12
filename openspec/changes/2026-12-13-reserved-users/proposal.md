# Proposal

## Why

MiraiAccount (the team's OIDC identity provider) supplies `preferred_username`, and the panel's SSO flows key account matching on that claim: the bootstrap flow binds/promotes the account whose name equals the claim, and the registration allowlist auto-provisions an account whose name equals an allowlist entry. This makes the panel-side username namespace an identity surface: if someone registers a local account named `alice` before the real `alice` ever logs in via MiraiAccount, the bootstrap bind and any manual binding resolve to the wrong panel account, and an allowlist entry for `alice` silently stops provisioning (`existUserName` is true) while the squatter keeps a valid password login.

Today the only protection is the absence of a public self-registration route: accounts are created by administrators (POST `/api/auth`), the first-run installer, the SSO allowlist path, and the legacy exchange path. But an ordinary administrator can already create any name — including names that mirror the operators' MiraiAccount usernames or near-super-admin names — with nothing flagging the collision risk. The team wants a first-class "reserved user" concept: administrators pre-create placeholder accounts that hold the real usernames, cannot be logged into, and are automatically bound and activated when the matching MiraiAccount subject first logs in.

## What Changes

- **Reserved user accounts**: administrators create accounts marked `reserved = true`. A reserved account:
  - SHALL have an unusable credential: password login is refused for reserved accounts regardless of the stored password, and API keys / 2FA are not usable while reserved.
  - SHALL be excluded from ordinary visibility where it would be misleading: it renders in the user list with an explicit "reserved" tag (not hidden — operators must see that the name is taken).
  - SHALL behave like a normal account for username-collision purposes: `existUserName` stays true, so the allowlist will not double-provision and no one else can register the same name.
- **Reserved activation on first MiraiAccount login**: when an SSO callback (bootstrap, allowlist provisioning, or the bind flow) resolves a subject whose `preferred_username` equals a reserved account's username, the panel binds the subject to the reserved account, clears the reserved flag, and logs the user in — replacing the current behaviors that bind an existing (possibly squatted) account or skip provisioning.
  - Allowlist presets apply on activation: if the reserved username has an allowlist entry, the entry's permission preset and pre-assignments are applied to the reserved account at the moment of activation; otherwise the account keeps the permission the administrator set when reserving.
  - If the reserved account is somehow already SSO-bound (operator pre-bound it manually), activation degrades to the existing "already bound" handling — the incoming subject is not merged silently.
- **Management surface**: the user editor gains a "reserved" flag (create and edit); reserved accounts appear in the user list with a localized tag; deleting a reserved account follows the existing deletion rules (administrator-gated; super-administrator protections unchanged).
- **Registration collision guard (server-side)**: every account-creation surface that is not itself reserved-aware (administrator create, exchange path) continues to work, but the SSO allowlist provisioning and bootstrap bind paths MUST prefer a reserved-account match over name-squatting scenarios as specified above. No public self-registration is introduced (unchanged from the upstream behavior).

## Capabilities

### Modified Capabilities

- `user-management`: User Account Model gains the reserved flag and its semantics; Administrative User Creation gains the reserved creation path; Administrative User Editing gains toggling the flag (with explicit rules for un-reserving).
- `user-authentication`: Password Login gains the reserved-account refusal; SSO Login gains the reserved-activation branch (bind + activate + preset application) ahead of the existing bind flow.

No new capability is introduced: reserved users are an account-lifecycle concern layered on the two existing capabilities.

## Impact

- `panel/src/app/entity/user.ts`: new `reserved = false` field (persisted via the existing `StorageSubsystem`; absent = false for legacy rows).
- `panel/src/app/service/user_service.ts`: `create` accepts the flag; `checkUser` refuses reserved accounts; a small `activateReserved(uuid, sub)` helper that binds + clears the flag.
- `panel/src/app/routers/manage_user_router.ts`: POST `/auth` passes `reserved` through; DEL and password-reset behavior unchanged (a reserved account may be deleted or reset like any other).
- `panel/src/app/routers/sso_router.ts`: bootstrap bind branch, allowlist provisioning branch, and credential bind flow check `reserved` before the existing `existUserName` handling and route through activation.
- `panel/src/app/routers/login_router.ts`: no change (the refusal lives in `checkUser`, so both password login and credential binding are covered by one gate).
- `frontend/src/widgets/UserList.vue`: reserved checkbox in the editor, tag in the list; i18n keys across all 12 locales.
- New i18n keys: reserved tag, reserved login refusal, reserved activation notice.

## Assumptions

- MiraiAccount remains the only identity provider; activation keys on `preferred_username` equality, case-sensitively (matching the existing allowlist comparison).
- Reserved accounts keep unusable credentials even though `create` still requires a policy-passing password (the panel's editor requires one); the password field is a formality while reserved — activation never changes it, and password login is refused at the gate, not by password content.
- Activation does not send email or other external notifications; the user simply lands in the panel.
