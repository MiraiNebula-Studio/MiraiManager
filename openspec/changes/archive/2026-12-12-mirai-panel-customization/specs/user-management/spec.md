# Spec Delta

## MODIFIED Requirements

### Requirement: User Deletion and Assignment Cleanup

The system SHALL allow only administrators to delete users in bulk by uuid, removing each account's in-memory record and persisted file. Deleting an instance SHALL remove that instance from every user's assignment list, and user deletion SHALL release all of that user's instance assignments. **A deletion request SHALL be refused with an explicit localized error when it targets the acting administrator's own account, or when it would remove the last remaining administrator account.**

#### Scenario: Bulk delete removes accounts and cleans assignments

- **WHEN** an administrator bulk-deletes user uuids that include neither their own account nor the last administrator
- **THEN** each listed account is removed from the user registry and its persisted record is deleted

#### Scenario: Self-deletion refused

- **WHEN** an administrator includes their own uuid in a deletion request
- **THEN** the request fails with an explicit "cannot delete yourself" error and the account remains

#### Scenario: Last administrator refused

- **WHEN** a deletion request would leave zero administrator accounts
- **THEN** the request fails with an explicit "last administrator" error
