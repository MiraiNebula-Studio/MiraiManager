# permission-points Specification

## Purpose

Fine-grained authorization points with a numeric compatibility bridge, super-administrator protection, and MiraiAccount bootstrap. Introduced by the team-authz change (2026-12-12).

## Requirements

### Requirement: Permission Point Model

The panel SHALL authorize routes by permission points: each route declares a required point from a stable catalog (`user:manage`, `instance:create`, `instance:operate`, `node:view`, `node:manage`, `settings:write`, `market:manage`, `telemetry:manage`, `*`), and a request passes when the caller's granted point set covers the requirement OR the caller's numeric permission level satisfies the route's legacy level gate. Every user SHALL store an optional point set; absent sets preserve legacy numeric behavior exactly. Points SHALL only be granted by holders of `*` or by administrators holding the granted point themselves.

#### Scenario: Point grant satisfies a route the numeric level would not

- **WHEN** a user with permission 1 is granted `settings:write` and requests a settings route gated at level 10 with required point `settings:write`
- **THEN** the request passes the point check without raising the numeric level

#### Scenario: Legacy account without points is unaffected

- **WHEN** a user with permission 10 and no stored point set requests any route gated at level 10
- **THEN** the legacy numeric check passes as before

#### Scenario: Grant without holding is refused

- **WHEN** an administrator holding only `instance:create` attempts to grant `user:manage` to another user
- **THEN** the grant is rejected

### Requirement: Super Administrator

The panel SHALL define a super administrator as a holder of the `*` point (compatibility value `permission = 100`). A super administrator SHALL pass every gate. Administrators without `*` SHALL NOT delete, demote, or password-reset a super administrator, SHALL NOT grant permission points they do not hold, and the system SHALL refuse any mutation that would leave zero `*` holders.

#### Scenario: Administrator cannot delete a super administrator

- **WHEN** an administrator without `*` attempts to delete a user whose point set contains `*`
- **THEN** the deletion is rejected with a localized error

#### Scenario: Last super administrator is protected

- **WHEN** a mutation would remove the final `*` holder (demotion or deletion)
- **THEN** the mutation is rejected

#### Scenario: Super administrator passes every gate

- **WHEN** a `*` holder requests any route regardless of declared level or point
- **THEN** the request is authorized

### Requirement: Super Administrator Bootstrap via MiraiAccount

The panel SHALL provide a super-administrator bootstrap flow that saves an OAuth2 Client ID and Client Secret (recording the standard SSO configuration), redirects the operator to the identity provider's authorization endpoint with a bootstrap marker in the session, and, on a valid callback when no `*` holder exists, creates the super-administrator account from the authorized subject's username with `permission = 100`, the full point set, and the subject bound, then logs the user in. When a `*` holder already exists, initiating the bootstrap redirect SHALL require an authenticated super-administrator session, and a callback carrying a bootstrap marker set without such a session SHALL be refused.

#### Scenario: First bootstrap creates the super administrator

- **WHEN** no `*` holder exists and the operator completes MiraiAccount authorization after saving Client ID and Secret
- **THEN** an account named after the authorized username is created with super-administrator points, the subject is bound, and the user is logged in

#### Scenario: Bootstrap with an existing super administrator requires one

- **WHEN** a `*` holder exists and a callback with a bootstrap marker arrives whose marker was not set by an authenticated super-administrator session
- **THEN** no account is created or modified and the marker is cleared

### Requirement: Super Administrator Uniqueness

The panel SHALL keep at most one super administrator (`*` holder): ordinary routes SHALL refuse to create or promote any account to super administrator once a `*` holder exists — regardless of the caller's privileges (the only legitimate source of the first `*` holder is the bootstrap flow above). Resource self-grant SHALL also be closed for the `*` holder: a super administrator SHALL NOT assign nodes or instances to their own account through the assignment routes (they already hold implicit access to everything).

#### Scenario: Creating a second super administrator is refused

- **WHEN** a `*` holder exists and any caller attempts to create an account with `permission = 100` or the `*` point
- **THEN** the creation is rejected with a localized uniqueness error

#### Scenario: Promoting a second super administrator is refused

- **WHEN** a `*` holder exists and any caller attempts to raise an existing account to `permission = 100` or grant it the `*` point
- **THEN** the mutation is rejected with the same uniqueness error

#### Scenario: Super administrator cannot self-assign resources

- **WHEN** the `*` holder attempts to change their own node assignment list or instance assignment list
- **THEN** the mutation is rejected (implicit access makes self-assignment unnecessary and it weakens the audit chain)
