# sso-registration-allowlist Specification

## Purpose

Administrator pre-registered usernames auto-provisioned on first MiraiAccount login. Introduced by the team-authz change (2026-12-12).

## Requirements

### Requirement: SSO Registration Allowlist

Administrators SHALL maintain a per-username allowlist where each entry carries a permission preset (numeric level and optional point set, optional pre-assigned instances and nodes). When an SSO callback delivers a valid subject that is bound to no account, and the subject's `preferred_username` matches exactly one allowlist entry, the panel SHALL create the account with the entry's preset, bind the subject, and log the user in. A subject whose username matches no entry SHALL NOT be provisioned and SHALL receive a localized refusal. Allowlist usernames SHALL be unique and pass the existing safe-name validation.

#### Scenario: Allowlisted first login auto-provisions

- **WHEN** a subject with `preferred_username` `alice` matches an allowlist entry granting permission 5 with points `["instance:operate"]` and no account bound
- **THEN** an account `alice` is created with that preset, the subject is bound, and the user is logged in

#### Scenario: Unlisted username is refused

- **WHEN** a subject with `preferred_username` `mallory` matches no allowlist entry and no account bound
- **THEN** no account is created and the flow shows the localized not-allowed error

#### Scenario: Duplicate allowlist username is rejected

- **WHEN** an administrator saves an allowlist containing the same username twice
- **THEN** the settings update is rejected with a validation error
