# Spec Delta

## MODIFIED Requirements

### Requirement: Password Login
The system SHALL authenticate a login request by user name and password, and SHALL return a session token on success. When the matched account has 2FA enabled, the system SHALL verify the TOTP code before the password and SHALL answer with a "need 2FA" challenge when no code was supplied. Credential login SHALL accept only the super administrator; every other account SHALL be refused at the shared login gate regardless of password correctness, without revealing whether the account exists.

#### Scenario: Successful login issues a token
- **WHEN** a valid user name and password are submitted for the super administrator
- **THEN** the system establishes a session and returns the session token

#### Scenario: Wrong password fails
- **WHEN** a valid user name is submitted with an incorrect password
- **THEN** the login is rejected, no session is created, and the failure counts toward the IP failure record

#### Scenario: Two-factor challenge is issued
- **WHEN** a login request for a 2FA-enabled account omits the TOTP code
- **THEN** the system answers with the need-2FA challenge and does not establish a session

#### Scenario: Two-factor code precedes password check
- **WHEN** a login request for a 2FA-enabled account carries an invalid TOTP code
- **THEN** the login is rejected regardless of password correctness

#### Scenario: Already authenticated request is idempotent
- **WHEN** a login request arrives on an already authenticated session
- **THEN** the system reports the existing login state without creating a new session

#### Scenario: Non-super-administrator credential login is refused
- **WHEN** any account other than the super administrator submits a credential login
- **THEN** the request is refused with the localized super-admin-only error and no session is created

### Requirement: SSO Login

The system SHALL support federated login via OIDC with PKCE, storing state, nonce, and code verifier in the session with a bounded time-to-live, validating the state on callback (nonce is additionally checked for OIDC), and deriving the external subject identifier. A callback whose subject is already bound to an account SHALL log that account in; an unbound subject whose `preferred_username` matches the SSO registration allowlist SHALL be auto-provisioned, bound, and logged in; any other unbound subject SHALL enter the binding flow. Credential-based binding SHALL be refused: accounts come into existence only through the SSO registration allowlist, the bootstrap flow, and administrator creation.

#### Scenario: Bound subject logs in

- **WHEN** an SSO callback validates and its subject is already bound to an account
- **THEN** that account is logged in and a session token is issued

#### Scenario: Allowlisted unbound subject auto-provisions

- **WHEN** an SSO callback validates for an unbound subject whose username matches the allowlist
- **THEN** the account is created per the allowlist preset, bound, and logged in

#### Scenario: Unlisted unbound subject enters binding

- **WHEN** an SSO callback validates for an unbound subject not matching the allowlist
- **THEN** the session enters the pending-bind state and no account is logged in

#### Scenario: Credential binding is refused

- **WHEN** a pending subject attempts username/password binding
- **THEN** the binding is refused with a localized error

### Requirement: SSO Discovery and Bind-Session Visibility
The system SHALL expose public SSO discovery settings (enabled, auto-redirect) without secrets, and SHALL report pending bind status: a pending bind exists when the session carries a bind subject younger than 10 minutes whose subject is not yet bound to any account. The pending bind state SHALL expire after 10 minutes for both bind endpoints.

#### Scenario: Public config never includes secrets
- **WHEN** an unauthenticated client requests the public SSO config
- **THEN** the response carries discovery fields only and no client secret

#### Scenario: Bind status expires with the pending session
- **WHEN** the bind subject is older than 10 minutes
- **THEN** the bind status reports nothing pending and bind attempts are refused

#### Scenario: Occupied subject clears pending status
- **WHEN** the pending subject has already been bound to an account
- **THEN** bind status reports nothing pending (current behavior)
