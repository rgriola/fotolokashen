# Location Visibility

**Last updated:** December 21, 2026, 1:57 PM EST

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

Both PATCH endpoints also accept an optional `expectedVisibilityPolicy`:
`people_i_follow`, `followers`, or `approved_followers`. An invalid value
returns **400 `INVALID_VISIBILITY_POLICY`**; a value different from the
serving deployment's current policy returns **409
`VISIBILITY_POLICY_CHANGED`** without writing visibility, assessment, or
other location changes. The owner's `GET /api/locations/{locationId}/share`
response reports the current `visibilityPolicy` and is private/no-store.
Clients must refresh and ask for confirmation after a policy conflict.
Omitting the policy remains supported for older clients, and older deployments
do not enforce it. This precondition alone does not make a mixed-version
rollout safe.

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

## Temporary capability links

The location creator can create one active seven-day link per location.
`public` links permit signed-out access; `private` locations cannot be shared.
For `following`, the viewer must be signed in and follow the creator. Under
`people_i_follow`, the creator must also follow the viewer; when approval is
disabled, existing followers are sufficient under the `followers` policy.
The link and follower relationship are rechecked on access.

The creator can list and revoke links created for the location, including
legacy links created by other savers. Older duplicate links remain active until
revoked or expired, and prevent creating another link. Changing visibility
revokes active links; a same-value save does not. A new link can be created
after all previous links expire or are revoked.

| Method and path | Access | Behavior |
| --- | --- | --- |
| `POST /api/locations/{locationId}/share` | Creator session | Create a token; returns `shareId`, `shareUrl`, and `expiresAt`. An active link returns **409 `ACTIVE_SHARE_LINK_EXISTS`**; blockers return **403 `PRIVATE_LOCATION`**, **`PRIVATE_ACCOUNT`**, **`NOT_LOCATION_CREATOR`**, or **`SHARING_UNAVAILABLE`** when availability cannot be confirmed. |
| `GET /api/locations/{locationId}/share` | Saved-location owner | Lists active links' IDs and dates only; the creator sees all links for the location. Returns `canCreateShare` and `shareBlockReason` (`null`, `private_account`, `private_location`, `not_creator`, or `unavailable`). Token URLs are not recoverable. |
| `DELETE /api/locations/{locationId}/share/{shareId}` | Creator or link's save owner | Revoke that link; returns `success` and `revokedAt`. |
| `GET /api/share/{token}` | Public token, or token and authorized session | Resolve the permitted preview or details, including one-hour photo URLs. |
| `GET /s/{token}/og-image` | Public token | Stream a signed primary-photo variant for public and following-restricted links (page metadata also includes the location name). Private, account-restricted and unavailable links use the generic preview. _(Updated 2026-12-28 21:00 EST)_ |

Tokens contain 128 bits of randomness; only the SHA-256 token hash is stored.
Public anonymous previews expose the location name, address, production notes,
and primary photo. Authorized signed-in viewers may receive additional details
according to the existing location and contact access rules. The page is
`noindex`, `no-referrer`, and served with
`private, no-store`. Unknown, expired and revoked tokens return the same
unavailable response. Legacy
`/{username}/locations/{id}` and `/shared/{id}` pages no longer render location
data and direct viewers to request a new link.

Web page and API resolutions share a per-IP quota of 60 requests per 15 minutes;
exhausting it returns 429 with `Retry-After`. The Apple app-site association
routes `/s/*` links to iOS and no longer associates the retired location paths.
Speed Insights drops events for capability pages rather than collecting bearer
URLs. Hosting/access-log collection must also redact `/s/{token}` and
`/api/share/{token}` paths; never include tokens in diagnostic messages.

Revocation immediately blocks future page, API, and Open Graph image requests.
A photo URL issued before revocation may remain usable until its one-hour
expiry, and social platforms may retain previews they already fetched. The
ImageKit unsigned-request restriction remains a Phase 5 operation; until it is
enabled, signed query URLs alone do not prevent someone from stripping the
signature and requesting an otherwise unsigned image URL.

The friends feed includes public saves from users the viewer follows and
`following` saves from users who follow the viewer. Viewer-specific location
lists and photo metadata use `Cache-Control: private, no-store`. Pages and APIs
validate the live session and active account before granting signed-in access.
Signed-out location pages omit contact person, phone, entry point and permit
details. The former username/location detail and numeric `/shared/{id}` pages
now return an unavailable-link message instead of rendering location data.

The owner-facing share dialog describes the applicable audience or a confirmed
sharing blocker. Private accounts and private locations always block share
links, regardless of `FEATURE_LOCATION_PRIVACY_CEILINGS`. Setting an account
to private revokes its active links, including links on its created locations;
switching away from private also revokes any remaining legacy links. Revoked
links are not restored when the account becomes public again. The dialog
distinguishes connection, session, rate-limit and server
errors from privacy restrictions. Unknown visibility blocks link creation rather
than assuming `public`. The web server enforces the rules for all clients; iOS
still requires a separate integration update.

Signed images, including avatars and banners, are a separate rollout phase.
Do not enable ImageKit's unsigned-request restriction until that phase and the
required iOS update are complete. Until then, the one-hour ImageKit signatures
on shared photos are not enforced against requests that remove the signature.
Staged-upload retention, shared rate limits, atomic saves, and deployment
requirements are documented in
[Staged photo cleanup](../deployment/STAGED_PHOTO_CLEANUP.md).

Uploads through `/api/photos/upload` are re-encoded with their orientation
applied and embedded metadata stripped. Existing files, the profile-specific
upload routes and the legacy direct-to-CDN path still require separate
EXIF-removal work before media privacy is complete.
The legacy credential endpoints `/api/imagekit/auth` and
`/api/locations/[id]/photos/request-upload` return `410 DIRECT_UPLOAD_DISABLED`.
Previously issued credentials can remain valid until their expiry; allow that
window to pass after all old server instances stop issuing them. In-flight
confirmations verify the storage file belongs to the uploader and fetch a signed
original for the configured scan. This does not complete the signed-media
rollout; other attachment and upload paths still need review.
A `Location` and its photos can also be shared by multiple saves; other
location-discovery and media access paths retain their existing policy gates.

## Migration and deployment

The one-link limit and visibility-change revocation use the location creator's
database row as a transaction lock; no new schema migration is required. Deploy
all share-creation and visibility-writing instances together. Older instances
do not take this lock consistently and can create duplicates or leave links
active during visibility changes. Stop or drain them before relying on these
invariants.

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

`20261202202600_add_revocable_share_links` creates the `share_links` table.
It stores the token hash and expiry/revocation metadata, with cascading foreign
keys to the owner and saved location.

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
