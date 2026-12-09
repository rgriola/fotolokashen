# Staged location-photo lifecycle

## API compatibility and limits

- `POST /api/photos/upload` keeps its existing multipart request and response.
  Location uploads first persist an intent, then the authoritative ImageKit file
  ID/path. Avatars and banners are not staging-cleanup candidates.
- Photo uploads have a shared **150 requests/account/hour, 300 requests/IP/hour**
  budget. Photo associations have a separate shared budget of the same size
  across `POST /api/photos`, `POST /api/locations/:id/photos`,
  legacy `POST /api/locations/:id/photos/:photoId/confirm`, location creation
  with photos, and location PATCH with new photos. These are request budgets,
  not per-file counts; the existing 25-photo/location cap still applies.
- Production upload/association limiting fails closed with 503 if Upstash is
  unavailable/misconfigured. Genuine limit exhaustion remains 429 + `Retry-After`.
- Staging lasts **seven days from upload**, not from opening/closing a tab.
  A pending upload remains usable until cleanup actually claims it. Once
  claimed, association is refused with `409 PHOTO_UPLOAD_UNAVAILABLE` when the
  ledger fence is encountered. Existing ownership validation can instead return
  `400 INVALID_PHOTO_UPLOAD` if storage has already disappeared. Clients must
  upload the local original again. Merely keeping a tab open does not extend
  retention. Successful association removes the file from staged expiration.
- Prefer atomic `POST /api/locations` with `photos`. It commits the location,
  UserSave, photos and ledger transitions together. The first explicitly
  selected primary photo wins; otherwise the first unique photo is primary.
  Creating a location and separately POSTing photos is still supported for
  existing iOS/API clients, but those HTTP requests cannot be atomic. Clients
  must surface failed associations and retain retryable references rather than
  reporting a complete photo save.

## Safety boundaries

The ledger is additive, with **no ImageKit inventory scan or legacy backfill**.
Untracked pre-existing storage is never selected by the expiration worker.
Ledger rows deliberately do not cascade with user/account deletion, so failed
uploads remain auditable.

All supported association routes acquire the same PostgreSQL transaction-scoped
advisory locks for both file ID and path, in deterministic order. Association
marks the staged upload `associated` in the same transaction as the Photo write.
The cleanup worker takes those locks, rereads the ledger, and checks for **any**
Photo referencing either its ID or path. It then commits a `deleting` fence
before calling ImageKit outside the transaction. Every subsequent association
rejects `deleting`/`deleted` rows. A network failure or worker crash therefore
cannot reopen the file for association. Never remove terminal ledger rows
without a separate reviewed retention/migration strategy.

ImageKit deletion failures retain the fence, record an error, and retry no
sooner than one hour later. Provider-confirmed 404 is already treated as an
idempotent deletion by the existing storage adapter. Unknown provider errors
are not treated as absence/success.

`DELETE /api/locations/:userSaveId` retains its existing last-save behavior:
it unsaves normally, but the creator deleting their final save deletes the
Location and cascaded Photo records. Under a location-row lock it rechecks the
caller/save ownership and other saves, then commits `mediaDeletionPending`.
Every Photo addition and legacy confirmation checks that fence under the same
row lock; concurrent additions either commit before the deletion snapshot or
receive `409 LOCATION_DELETION_PENDING`.

The deletion verifies authoritative storage ownership against each recorded
uploader and obtains ID/path locks before fencing files. Files referenced by
another location are retained, even if this location contains multiple rows for
the same file. Only verified unshared blobs are removed. A failed ImageKit
deletion returns 503 and **retains the Location, UserSave and Photo records**.
Retry the same DELETE; persisted `deleting`/`deleted` file fences permit recovery
when earlier files were already removed. Final location deletion is permitted
only after all required blob deletions succeed, with a final locked check of
ownership/saves. Errors never downgrade the operation into a successful unsave.
There is no automatic rollback of already completed external deletions: a
partially completed deletion remains fenced and must be retried. Unverifiable
legacy ownership returns 409 and requires operator reconciliation. Do not clear
the location fence without reviewing which files have already been removed.

Explicit `DELETE /api/photos/:id` verifies uploader ownership against storage.
It preserves the blob if another Photo references its ID/path, deleting only
the requested Photo row. For the last reference it commits the same deletion
fence first. ImageKit failure returns 503 and retains the Photo row; retry the
same DELETE. If the process crashes after ImageKit succeeds, that durable fence
permits idempotent retry even when storage metadata is now missing. Such a
fence with a remaining Photo is surfaced for operator attention, not silently
deleted by staged expiration. Legacy unverified/missing-uploader photos fail
closed and need operator review rather than guessed ownership.

New direct-upload credentials remain disabled. Legacy confirmations retain
authoritative metadata validation and signed scanning, and now use the same
association/deletion fences. They never delete a blocked file still referenced
by any Photo.

## Deployment (operator actions; not automatic migrations)

1. Review and apply `20261209000000_track_staged_photo_uploads` **before** routing
   requests to this release, using the normal production migration workflow:
   `npx prisma migrate deploy`. This adds the empty ledger table/indexes and the
   default-false Location deletion fence; it does not backfill storage, sweep
   storage or delete application data. Generate the
   client with `npx prisma generate` (production build already does this).
2. Set production `CRON_SECRET`, `UPSTASH_REDIS_REST_URL`,
   `UPSTASH_REDIS_REST_TOKEN`, and the existing ImageKit configuration. Preview
   and local databases also need the migration before exercising uploads.
3. Deploy `vercel.json` and confirm Vercel actually registers
   `/api/cron/staged-photo-cleanup` at **13:30 UTC daily**, alongside the existing
   account-media-cleanup and inbound-email cron jobs. Vercel schedules production
   deployments only. Outside Vercel, an authenticated external scheduler is
   required; code/config alone does not establish a running scheduler.
   Drain/retire older deployments and background/API writers that do not honor
   the location and file fences before using the new destructive paths or
   activating cleanup. Protect old deployment URLs from continuing to serve
   write traffic; mixed-version writers are outside this locking guarantee.
4. Monitor cron status, invocation gaps, errors, and `remaining`/`unresolved`.
   Do not rely on Vercel automatically retrying a failed cron invocation.
   The route drains batches of 10, bounded to **250 files/invocation**, a
   **45-second execution scheduling budget**, and a 60-second platform duration.
   It stops starting files with less than 10 seconds of budget remaining and
   bounds each provider wait to at most 10 seconds. An abandoned 25-photo batch
   can therefore drain in one daily run when provider/database latency permits.
   The budget is soft for database/in-flight work; platform termination remains
   possible and persisted fences support retry. A provider call can complete
   remotely after a timeout; its fence remains closed throughout, so retry is
   idempotent and association cannot race a late deletion.
   For larger abandonment volume, configure a more frequent scheduler
   supported by the deployment plan, or invoke the protected route repeatedly
   to drain backlog. A `remaining > 0` response is **503**, not silent success.
   A retry deferred by the one-hour lease will remain visible in that backlog.
   Appropriate frequency/capacity and alerting must be provisioned before
   treating expiration as an operational retention guarantee.
5. After rollout, perform a controlled non-production upload/association and an
   expired-upload cleanup smoke test against an isolated migrated database and
   test storage. Unit tests mock Prisma; real PostgreSQL locking and deployed
   scheduler execution require this integration verification.

To invoke the worker from an approved operator environment:

```sh
curl --fail-with-body --header "Authorization: Bearer $CRON_SECRET" \
  "$APP_ORIGIN/api/cron/staged-photo-cleanup"
```

This command **deletes due tracked unassociated storage**; do not run it against
production as a read-only health check.

## Failure reconciliation and limitations

An upload can succeed externally while the process crashes or the database
fails before recording the returned file ID/path. Its pre-upload intent retains
the unique server-generated `uploadName` and owner, but cleanup must not infer
a deletion target from a filename or folder. After seven days such an unresolved
intent makes the worker return 503. Reconcile manually against authoritative
provider metadata; no guessing or broad folder deletion is performed. Known
provider upload failures also retain their intent because network errors may
be ambiguous.

No automatic collection of associated files, unsaved locations, avatars,
banners, legacy storage or terminal ledger rows is introduced. Existing
account-deletion cleanup remains a separate workflow/policy; this change does
not make its broad folder cleanup or out-of-band/admin SQL writers participate
in these association locks. Any future Photo writer must use the shared
association helper within its Photo transaction and check
`lockLocationForPhotoWrite` before inserting/updating a Photo. Future save
writers targeting an existing Location must take its row lock and reject
`mediaDeletionPending`; currently location creation creates its own new Location.

## Local checks (no database migration execution)

```sh
npx prisma validate
npx prisma generate
npx tsc --noEmit --incremental false
npm test -- src/app/api/photos src/app/api/locations \
  src/app/api/cron/staged-photo-cleanup \
  src/lib/__tests__/stagedPhotoUploads.test.ts \
  src/lib/__tests__/rateLimit.test.ts \
  src/lib/__tests__/photoUploadOwnership.test.ts \
  src/lib/storage/__tests__/deletion.test.ts
```
