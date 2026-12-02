# Location Visibility

Location visibility is set on each saved location:

| Value | Audience |
| --- | --- |
| `public` | Everyone, including signed-out visitors |
| `private` | The save's owner only |
| `following` | The owner and people the owner follows, when signed in |

`following` is directional: if Alice follows Bob, Bob can see Alice's
`following` saves; Alice cannot see Bob's unless Bob also follows Alice. Profile
privacy and its `followers` option remain separate. The old account-wide
`showSavedLocations` setting no longer controls saved locations.

`PATCH /api/v1/locations/{userSaveId}/visibility` and
`PATCH /api/locations/{locationId}` accept only the three values above.
Old `unlisted` and `followers` values are rejected. Requests to change the
removed account-wide setting return an explicit error rather than succeeding
without changing access.

## Optimistic concurrency

Each owner save response includes `userSave.visibilityVersion`, initially `0`.
The profile save wrapper also includes `visibilityVersion`. Both visibility
PATCH endpoints require a precondition whenever `visibility` is supplied:

```json
{ "visibility": "private", "expectedVisibilityVersion": 0 }
```

For `PATCH /api/locations/{locationId}`, also send
`"expectedUserSaveId": 123` using the returned `userSave.id`. It must be a positive
JSON safe integer. Missing IDs return **428 `USER_SAVE_ID_REQUIRED`**, malformed
IDs return **400 `INVALID_USER_SAVE_ID`**, and a different current save ID returns
**409 `VISIBILITY_CONFLICT`** without persisting any metadata. This fences a
delayed request from a deleted save against a replacement save starting at version
`0`. The dedicated v1 visibility endpoint already fences identity by its save-ID
path and does not require this additional body field. The web share dialog uses
that dedicated endpoint; the general web update type requires both preconditions
for explicit visibility changes.

The version must be a nonnegative JSON safe integer (not a string or `null`).
Missing versions return **428 `VISIBILITY_VERSION_REQUIRED`**; malformed versions
return **400 `INVALID_VISIBILITY_VERSION`**. A stale version returns
**409 `VISIBILITY_CONFLICT`**, with a user-visible refresh/retry message.
An exhausted PostgreSQL Int version (`2147483647`) also returns a controlled
conflict rather than overflowing or wrapping.
The conditional database update increments the version even for a same-value
write. Replaying a request after a timeout cannot overwrite a newer choice.
`PATCH /api/v1/locations/{userSaveId}/visibility` returns
`{ "success": true, "visibility": "private", "visibilityVersion": 1 }`;
the general location PATCH returns the updated version in `userSave`.

The general location PATCH commits its location metadata, save fields and photo
changes in one transaction. A visibility conflict leaves all these fields
unchanged. Metadata-only PATCH requests do not require or increment the version.
`POST /api/locations` only creates new location/save records (no upsert); new
saves start at version `0`, without a precondition, and honor explicit visibility.
There are no other application visibility-write paths.

On a conflict or uncertain timeout, do **not** automatically reapply the privacy
change. On explicit user retry, refresh the save with
`GET /api/locations/{userSaveId}`, display its current setting/version, and require
the user to select/confirm a new change. The web share dialog follows this flow.

The friends feed includes public saves from users the viewer follows and
`following` saves from users who follow the viewer. Viewer-specific location
lists and photo metadata use `Cache-Control: private, no-store`. Pages and APIs
validate the live session and active account before granting signed-in access.
Signed-out location pages omit contact person, phone, entry point and permit
details. The legacy `/shared/{locationId}` page and its metadata require at
least one save visible to the viewer.

Share URLs open only for viewers the save's visibility allows. Before sharing a
`private`, `following` or unrecognized-visibility save, the web share dialog and
iOS share buttons warn that recipients may not be able to open the link; iOS
requires "Share Anyway" to continue. Unrecognized visibility is never treated as
`public`.

Existing share URLs and unsigned ImageKit files are not capability-secure.
Revocable links and signed images, including avatars and banners, are separate
rollout phases. Do not enable ImageKit's unsigned-request restriction until
those phases and the required iOS update are complete. A `Location` and its
photos can also be shared by multiple saves, so a separate public save can
expose shared location content; resolving that ownership issue is a follow-up.

## Migration and deployment

After the consolidation migration below, apply the **new**
`20261202010000_visibility_optimistic_concurrency` migration. It adds
`user_saves.visibilityVersion INTEGER NOT NULL DEFAULT 0` and a nonnegative
CHECK constraint; existing saves initialize to `0`. It does not change visibility.
Regenerate Prisma Client before building. Apply the migration before promoting
the new server; coordinate web/iOS updates because legacy clients omitting the
precondition now receive 428 instead of changing visibility. Prevent old server
instances from accepting privacy writes during promotion: their unconditional
writes do not increment the version and would bypass concurrency protection.
Keep the column/constraint on code rollback, and disable privacy writes rather
than restoring an old unconditional writer. All future visibility writers,
including maintenance tools, must use conditional version checks/increments.

`20261202000000_consolidate_location_visibility` converts existing `unlisted`
and `followers` saves to `private`, and adds a database check for the three
supported values. In one transaction it locks the affected tables, rejects
unknown values or account settings whose removal could broaden access, records
the previous values of every changed save in
`location_visibility_migration_backup`, checks the conversion count, and adds
the constraint. The legacy account column remains for migration and rollback.

Before deploying, run the read-only audit against the **intended** database:

```bash
./node_modules/.bin/dotenv -e .env.local -- node scripts/audit-location-visibility.mjs
```

The audit lists aggregate visibility and account-setting counts, and exits
unsuccessfully if unknown values or potentially exposed saves exist. Resolve
any reported cases before migration. The audit never changes data.

**A push to `main` triggers the production migration automatically.** Before
pushing, obtain approval, take and verify an independent database backup, audit
production, and coordinate the database, server and iOS releases. In the gap
between database migration and server promotion, old code or clients can attempt
removed settings and receive errors; prevent old privacy-setting writes during
the transition. The migration's backup table is a targeted rollback aid, not
an independent database backup. Reconcile any changes made after migration
before restoring old values; do not blindly overwrite newer visibility choices.
