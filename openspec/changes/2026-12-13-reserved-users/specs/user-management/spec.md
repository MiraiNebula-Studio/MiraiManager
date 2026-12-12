# Spec Delta

## ADDED Requirements

### Requirement: Reserved Account Creation and Editing

Administrative user creation SHALL accept a reserved flag; a reserved account created through the administrative surface SHALL persist with the flag set and otherwise behave as a normal account record (permission, points, node grants all assignable at reservation time). Administrative editing SHALL accept the reserved flag and persist clear/set transitions under the D1 credential rule (clearing requires usable stored credentials). Existing account-creation requirements (duplicate refusal, name validation, password policy on the supplied password) SHALL apply to reserved creation unchanged.

#### Scenario: Administrator creates a reserved placeholder

- **WHEN** an administrator creates an account with the reserved flag, a valid username, and a policy-passing password
- **THEN** the account is stored with reserved set, occupies the username against duplicates, and cannot be logged into

#### Scenario: Administrator toggles the flag

- **WHEN** an administrator edits an account to set or clear the reserved flag
- **THEN** the transition persists; clearing an account without usable credentials is refused

#### Scenario: Reserved creation keeps other validation

- **WHEN** a reserved creation carries a duplicate or invalid username, or a policy-violating password
- **THEN** the existing corresponding refusal applies and no account is stored

## MODIFIED Requirements

### Requirement: Administrative User Creation

The system SHALL allow only administrators to create user accounts with an explicit permission level, and SHALL validate the user name and password policy and reject duplicate names before persisting the account. Creation SHALL additionally accept a reserved flag that stores the account as a reserved placeholder per the Reserved Account Creation and Editing requirement.

#### Scenario: Duplicate name is refused
- **WHEN** an administrator creates a user whose name already exists
- **THEN** the request is rejected and no additional account is stored

#### Scenario: Exchange purchase merges with existing names
- **WHEN** the exchange purchase path meets an existing account of the same name
- **THEN** the instance is assigned to that account instead of rejecting, and supplied user names shorter than 4 characters are refused (current behavior)

#### Scenario: Non-administrator cannot create users
- **WHEN** a user with permission below 10 attempts to create an account
- **THEN** the request is rejected as unauthorized

#### Scenario: Creation returns the new identity
- **WHEN** an administrator successfully creates a user
- **THEN** the response contains the new user's uuid, user name, and permission level and does not contain credentials

#### Scenario: Reserved placeholder creation
- **WHEN** an administrator creates a user with the reserved flag set
- **THEN** the account is stored as reserved, unusable for credential login, and still occupies the username

### Requirement: Administrative User Editing

The system SHALL allow only administrators to edit user records, applying only recognized fields (user name, profile flag, permission, timestamps, instances, password, API key, TOTP secret, 2FA flag, SSO subject, SSO-bound flag, reserved flag) and ignoring any other supplied keys. Permission level 0 SHALL be assignable. API key, TOTP secret, and SSO subject values equal to the secret mask literal `__MCSM_SECRET_DATA__` SHALL be treated as "no change" and MUST NOT be written to storage. Clearing the reserved flag SHALL require the account to hold usable stored credentials.

#### Scenario: Rename is format-validated only
- **WHEN** an administrator renames a user
- **THEN** the new name is format-validated but its uniqueness against other accounts is not re-checked (current behavior)

#### Scenario: Mask placeholder never overwrites secrets
- **WHEN** an administrative edit returns the secret mask placeholder in an API key, TOTP secret, or SSO subject field
- **THEN** the stored value for that field remains unchanged

#### Scenario: Unrecognized fields are ignored
- **WHEN** an administrative edit contains arbitrary extra keys in the config object
- **THEN** only recognized fields are applied and the stored record contains no unexpected properties

#### Scenario: Guest level is assignable
- **WHEN** an administrator sets a user's permission to 0
- **THEN** the change is persisted and the user is subsequently treated as GUEST

#### Scenario: Reserved flag transition rules
- **WHEN** an administrative edit sets the reserved flag on any account, or clears it on an account with usable stored credentials
- **THEN** the transition is persisted; clearing it on an account without usable credentials is refused with a localized error
