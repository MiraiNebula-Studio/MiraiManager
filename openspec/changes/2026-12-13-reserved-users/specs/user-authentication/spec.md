# Spec Delta

## ADDED Requirements

### Requirement: Reserved User Accounts

The system SHALL support marking a user account as reserved. A reserved account SHALL be refused by every credential-based authentication path (password login, two-factor flow, and SSO credential binding) regardless of stored credentials, and SHALL NOT authenticate via an API key while reserved. A reserved account SHALL continue to occupy its username: duplicate-name checks, the SSO registration allowlist, and bootstrap name matching SHALL treat the reserved account exactly like any existing account. Administrators SHALL be able to create, edit (set or clear the flag), and delete reserved accounts under the existing authorization rules.

#### Scenario: Reserved account refuses password login

- **WHEN** a login request submits the username of a reserved account with that account's stored password
- **THEN** authentication is refused and no session is created

#### Scenario: Reserved account refuses credential binding

- **WHEN** a pending SSO subject attempts username/password binding against a reserved account
- **THEN** the binding is refused with the same reserved-account error

#### Scenario: Reserved name blocks re-creation

- **WHEN** an administrator or allowlist flow attempts to create another account with a reserved account's username
- **THEN** the duplicate-name refusal applies unchanged

#### Scenario: Reserved account is visible and labeled

- **WHEN** an administrator lists users
- **THEN** reserved accounts appear with a distinct reserved indicator

#### Scenario: Un-reserving requires usable credentials

- **WHEN** an administrator clears the reserved flag on an account with no usable stored password
- **THEN** the request is refused with a localized error and the flag remains set

### Requirement: Reserved Activation on First SSO Login

When an SSO callback delivers a subject that is bound to no account and the subject's `preferred_username` equals the username of an unbound reserved account, the system SHALL bind the subject to that reserved account, clear the reserved flag, and log the user in. If the reserved username also matches an SSO registration allowlist entry, the entry's permission preset and pre-assignments SHALL be applied to the account at activation; otherwise the account retains its reserved-time permission. An SSO callback whose subject resolves to a reserved account that is already bound to a different subject SHALL be refused by the existing double-binding rule and MUST NOT merge subjects.

#### Scenario: Reserved account activates on matching first login

- **WHEN** an unbound subject with `preferred_username` `alice` resolves to the unbound reserved account `alice`
- **THEN** the subject is bound to that account, the reserved flag is cleared, and the user is logged in without a second account being created

#### Scenario: Allowlist preset applies at activation

- **WHEN** the activation-matching username also has an allowlist entry granting a permission preset with pre-assigned nodes
- **THEN** the reserved account receives that preset and node assignments at activation instead of creating a new account

#### Scenario: No allowlist entry keeps the reserved permission

- **WHEN** the activation-matching username has no allowlist entry
- **THEN** the account activates with the permission it had while reserved

#### Scenario: Bound reserved account is not merged

- **WHEN** an unbound subject resolves to a reserved account that already carries an SSO binding for a different subject
- **THEN** the flow is refused by the existing double-binding rule and both bindings are unchanged
