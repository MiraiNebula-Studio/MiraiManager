# Spec Delta

## MODIFIED Requirements

### Requirement: SSO Login

The system SHALL support federated login via OIDC or OAuth2 with PKCE, storing state, nonce, and code verifier in the session with a bounded time-to-live, validating the state on callback (nonce is additionally checked for OIDC), and deriving the external subject identifier. A callback whose subject is already bound to an account SHALL log that account in; an unbound subject whose `preferred_username` matches the SSO registration allowlist SHALL be auto-provisioned, bound, and logged in; any other unbound subject SHALL enter the binding flow. When SSO is enabled and SSO-only mode is configured, password login SHALL be disabled and credential-based binding SHALL also be refused.

#### Scenario: Bound subject logs in

- **WHEN** an SSO callback validates and its subject is already bound to an account
- **THEN** that account is logged in and a session token is issued

#### Scenario: Allowlisted unbound subject auto-provisions

- **WHEN** an SSO callback validates for an unbound subject whose username matches the allowlist
- **THEN** the account is created per the allowlist preset, bound, and logged in

#### Scenario: Unlisted unbound subject enters binding

- **WHEN** an SSO callback validates for an unbound subject not matching the allowlist
- **THEN** the session enters the pending-bind state and no account is logged in

#### Scenario: SSO-only refuses credential binding

- **WHEN** SSO-only mode is enabled and a pending subject attempts username/password binding
- **THEN** the binding is refused with a localized error
