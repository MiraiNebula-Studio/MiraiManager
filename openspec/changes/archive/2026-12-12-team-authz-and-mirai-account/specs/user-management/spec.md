# Spec Delta

## MODIFIED Requirements

### Requirement: Authorization Levels

The panel SHALL authorize users by the permission point model (see `permission-points`) overlaid on the legacy numeric ladder, where ADMIN is 10, USER is 1, GUEST is 0, any negative value is BAN, and 100 denotes super administrator (`*`). Intermediate numeric levels SHALL remain legal. The numeric check remains authoritative for users without a point set; the point check is authoritative for any point the caller holds; a request passes when either passes.

#### Scenario: Administrator passes every level gate

- **WHEN** a user with permission 10 and no point set requests an endpoint gated at any level
- **THEN** the level check passes

#### Scenario: Super administrator passes every gate

- **WHEN** a user with permission 100 requests any surface, including those comparing the exact administrator level
- **THEN** the request passes

#### Scenario: Intermediate levels are honored

- **WHEN** a user with permission 5 requests an endpoint gated at level 1 and another gated at level 10
- **THEN** the first request passes the level check and the second is rejected unless a held point covers it

#### Scenario: Permission changes take effect on the next request

- **WHEN** an administrator lowers a user's level or point set while the user holds an active session
- **THEN** the user's next request is evaluated against the newly stored state

#### Scenario: Unresolvable callers are treated as level 0

- **WHEN** a request cannot be resolved to a user account
- **THEN** it fails every level and point gate (default-deny)

## MODIFIED Requirements

