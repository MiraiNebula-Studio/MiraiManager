# node-assignment Specification

## Purpose

Whole-node grants to users with server-side read filtering. Introduced by the team-authz change (2026-12-12).

## Requirements

### Requirement: Node Assignment

Administrators (or holders of `node:manage` restricted to their own grants) SHALL assign whole nodes (daemonIds) to any user via an atomic list replacement. A user holding a node grant SHALL see that node in node-list endpoints (filtered server-side to granted nodes when not an administrator) and SHALL pass the instance-ownership check for every instance on a granted node. Assignment SHALL validate daemonIds against the registered remote services.

#### Scenario: Node grant covers its instances

- **WHEN** a regular user granted node `d1` requests an instance-scoped operation on any instance of `d1` present in the service list
- **THEN** the ownership check passes without per-instance assignment

#### Scenario: Node list is filtered for granted users

- **WHEN** a non-administrator with node grants requests `/service/remote_services_list`
- **THEN** only the granted nodes are returned

#### Scenario: Unknown daemonId is rejected

- **WHEN** a node assignment references an unregistered daemonId
- **THEN** the assignment is rejected without altering stored grants
