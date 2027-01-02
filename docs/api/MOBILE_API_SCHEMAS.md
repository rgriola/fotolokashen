# Mobile API Response Schemas (v1)

Existing-save visibility changes require `expectedVisibilityVersion` from the
returned save's `visibilityVersion`. Both location PATCH and the dedicated
visibility PATCH reject missing versions with 428 and stale versions with
409 `VISIBILITY_CONFLICT`. Location-ID PATCH also requires `expectedUserSaveId`
from the returned `userSave.id` (positive safe integer): missing 428, invalid 400,
mismatch 409. This prevents a deleted/recreated version-0 save from accepting an
old request. The dedicated save-ID visibility PATCH needs no extra identity field.
An exhausted Int version returns 409 instead of overflowing.
Both endpoints also accept optional `expectedVisibilityPolicy`; a stale
value returns 409 `VISIBILITY_POLICY_CHANGED`, and an invalid value returns
400 `INVALID_VISIBILITY_POLICY`. Older clients may omit it, so it is not a
substitute for a coordinated mixed-version rollout.
Never automatically replay privacy changes after
a timeout/conflict: explicitly refresh, show the current setting and let the
user confirm again. New saves start at version 0 without a precondition.
See [Visibility API](VISIBILITY_API_VERIFICATION.md).

**Last Updated**: January 1, 2027, 20:06 EST
**Purpose**: Define canonical response structures for `/api/v1/*` endpoints consumed by iOS/Android apps

---

## Permanent locations

GET and PATCH `/api/v1/users/me` return `isAdmin` and `role` for the
authenticated user. Only `isAdmin: true` may change a location's permanent
status. POST `/api/locations` accepts non-admin `isPermanent: false` for
compatibility but rejects `true` with 403; PATCH `/api/locations/{id}` rejects
non-admin status changes with 403 and ignores an unchanged submitted status.
Missing or unconfirmed admin status must not enable the client control.

---

## Follow requests and client compatibility

When `FEATURE_FOLLOW_APPROVAL` is enabled, clients must send
`X-Follow-Approval: pending-v1` with `POST /api/v1/users/{username}/follow`.
This declares that the client understands pending requests and must not show
them as approved follows. A newly created request returns HTTP 201 and an
existing pending request returns HTTP 200, both with
`{"success": true, "status": "pending"}`. Pending requests do not grant
follower access. A missing or unrecognized header returns HTTP 409 with code
`FOLLOW_APPROVAL_CLIENT_UPDATE_REQUIRED` and creates no request or follow.
Existing pending requests remain unchanged. Clients should display the error
and offer an update; do not retry automatically.

When the flag is off, the header is optional and the endpoint retains its
immediate-follow response. Older deployments ignore the header and can still
create immediate follows, so the header alone is not a rollout safety guarantee.
Clients that do not support pending requests must be updated and tested before
the approval flag is enabled.

### Incoming-request badge count

`GET /api/v1/users/me/follow-requests?cursor={id}` returns:

```json
{
  "requests": [],
  "nextCursor": null,
  "totalCount": 0
}
```

`requests` retains its existing requester objects and 50-item pagination.
`totalCount` is the total number of incoming pending requests for the authenticated
recipient, independent of the cursor. Count and page are read from the same database
snapshot. The response remains `private, no-store`; flag-disabled deployments
return 404. Older servers may omit `totalCount`; clients must not treat a partial
page's length as the exact badge count.

New pending requests send a notification email to the recipient; approval sends
one to the requester. Rejections, cancellation, repeat submissions, and repeated
decisions do not send email. Emails require a verified recipient address, the
existing `emailNotifications` preference, and suppression checks. Links only open
authenticated web pages; email clicks do not approve requests. No push permission
or device push token is involved.

Sending runs after the database commit, uses a stable Resend idempotency key per
request/event, and logs delivery failures without failing the successful social
action. This is a single attempted send, not a durable email queue: there is no
automatic resend after process interruption or provider failure. Development
email mode logs the event without sending. Delivery events use the existing Resend
webhook pipeline.

---

## Legal acceptance required

Protected authenticated endpoints return HTTP 403 when either legal acceptance
timestamp is missing or either accepted document version is outdated:

```json
{
  "error": "Accept the current Terms of Service and Privacy Policy to continue.",
  "code": "TERMS_ACCEPTANCE_REQUIRED"
}
```

This response does **not** invalidate the session. Keep existing credentials,
show the current Terms of Service and Privacy Policy, and require explicit
acceptance. POST `/api/onboarding/accept-terms` records both current versions;
then refresh GET `/api/v1/users/me` and retry the original action.
GET `/api/v1/users/me` remains available before acceptance, but PATCH does not.
Authentication, verification, logout, legal content, and authenticated
self-deletion remain accessible. See
[Sign-up security](../guides/SIGNUP_SECURITY.md#account-wide-legal-acceptance)
for the complete exception list and native rollout requirements.

## ⚠️ CRITICAL: Coordinate Field Names

> **NEVER use `latitude`/`longitude` in mobile API responses.**
> **ALWAYS use `lat`/`lng`.**
>
> This is the #1 cause of iOS decoding failures. When locations don't appear in the iOS app, check the API response field names first.

---

## 🎯 Core Principles

1. **Field Names**: Use `lat`/`lng` (NOT `latitude`/`longitude`) — matches Prisma schema and iOS models
2. **Null Safety**: Always use explicit `null` instead of omitting fields
3. **Date Format**: ISO 8601 strings (`toISOString()`)
4. **Pagination**: Consistent structure across all paginated endpoints

---

## 📍 Location Coordinate Fields

**❌ WRONG**:

```json
{
  "latitude": 37.7749,
  "longitude": -122.4194
}
```

**✅ CORRECT**:

```json
{
  "lat": 37.7749,
  "lng": -122.4194
}
```

**Rationale**: Matches Prisma schema (`Location.lat`, `Location.lng`) and Google Maps API conventions.

### Request Bodies (POST `/api/locations`)

The legacy web `POST /api/locations` endpoint accepts **either** key pair for backward compatibility:

| Sent by client           | Accepted? | Notes                                                         |
| ------------------------ | --------- | ------------------------------------------------------------- |
| `lat` + `lng`            | ✅ Yes    | **Preferred**. Matches `/api/v1/*` and Prisma schema.         |
| `latitude` + `longitude` | ✅ Yes    | Legacy. Used by older iOS builds and existing `/web` clients. |
| Both pairs present       | ✅ Yes    | `lat`/`lng` win.                                              |

iOS clients SHOULD migrate to `lat`/`lng` for consistency, but no breaking change is required.

---

## 📐 Standard Response Structures

### Location Object (Nested in User Saves)

Used in: `/api/v1/users/{username}/locations`, `/api/v1/locations/public`, `/api/v1/locations/friends`

```typescript
{
  "id": number,           // Location.id
  "placeId": string,
  "name": string,
  "address": string | null,
  "city": string | null,
  "state": string | null,
  "lat": number,          // NOT latitude
  "lng": number,          // NOT longitude
  "type": string | null,
  "rating": number | null,
  "photos": [
    {
      "id": number,
      "imagekitFilePath": string,
      "isPrimary": boolean,
      "caption": string | null,
      "sizes": {              // Signed ImageKit variants; each expires after one hour
        "thumbnail": string,  // 200x200 — grids, avatars, marker thumbs
        "card": string,       // 400x300 — list rows, location cards
        "gallery": string,    // 1200x800 — detail view, lightbox
        "full": string,       // 1600w   — high-res download / share
        "og": string          // 1200x630 — Open Graph / social share
      } | null
    }
  ]
}
```

Photo URLs are signed by the server and expire after one hour. API responses
containing signed photo URLs use `Cache-Control: private, no-store`; clients
must request fresh location data after an image URL expires. Do not construct
ImageKit delivery URLs from `imagekitFilePath`.

### Social Location Object (User's Public Profile)

Used in: `/api/v1/users/{username}/locations`

```typescript
{
  "id": number,           // UserSave.id (NOT Location.id)
  "caption": string | null,
  "savedAt": string,      // ISO 8601
  "visibility": string,   // "public", "private" (owner only), or "following"
  "visibilityVersion": number, // Nonnegative concurrency version for this save
  "location": {
    // Location object structure above
  }
}
```

Signed-out and unrelated viewers receive only public saves. A signed-in viewer
also receives `following` saves when the save's owner follows that viewer; the
owner receives their own private saves. Responses are `private, no-store`.

### Map Social Location Object (Friends/Public Map)

Used in: `/api/v1/locations/public`, `/api/v1/locations/friends`

The friends feed contains public saves from users the viewer follows and
`following` saves from users who follow the viewer. It excludes private saves
and the viewer's own saves, and is `private, no-store`.

```typescript
{
  "id": number,           // Location.id (flattened)
  "placeId": string,
  "name": string,
  "address": string | null,
  "city": string | null,
  "state": string | null,
  "lat": number,
  "lng": number,
  "type": string | null,
  "rating": number | null,
  "caption": string | null,
  "tags": string[],       // Saver's tags for this location (added 2026-09-20)
  "savedAt": string | null,
  // Only when FEATURE_SITE_ASSESSMENT_READS=true; null if unavailable or not authorized.
  "siteAssessment"?: {
    "lighting": string | null,
    "power": string | null,
    "facilities": string | null,
    "camera": string | null,
    "parking": string | null,
    "lodging": string | null,
    "access": string | null,
    "entryPoint": string | null,
    "operatingHours": string | null
  } | null,
  "photos": [             // Primary photo only (for thumbnail)
    {
      "imagekitFilePath": string,
      "sizes": {          // Same shape as Photo.sizes above (or null)
        "thumbnail": string,
        "card": string,
        "gallery": string,
        "full": string,
        "og": string
      } | null
    }
  ],
  "user": {
    "id": number,
    "username": string,
    "firstName": string | null,
    "lastName": string | null,
    "avatar": string | null
  }
}
```

Assessment access follows the location creator's saved-copy visibility, not
the visibility of the displayed save. Public is available to signed-in
viewers; following requires the creator to follow the viewer; private or
missing creator saves restrict access to the creator and site-wide admins.
The assessment property is omitted while the rollout flag is off.

### Pagination Metadata

Two paginations styles are in use. New endpoints SHOULD adopt **cursor-based**.

**Cursor-based** (preferred — used by `/api/v1/locations/friends`, `/api/v1/locations/public`):

```typescript
{
  "locations": [...],          // Page of records (length <= limit)
  "limit": number,             // Page size requested (clamped server-side)
  "total": number,             // Length of THIS page only (legacy field)
  "hasMore": boolean,          // True if another page exists
  "nextCursor": string | null  // Pass back as `?cursor=` to fetch next page
}
```

Client request: `GET /api/v1/locations/public?limit=50&cursor=<previousNextCursor>`

- Cursor is the `UserSave.id` of the last record in the previous page (opaque string).
- When `nextCursor` is `null`, no more pages.
- Ordering is `savedAt DESC, id DESC` (deterministic — safe across cursor jumps).

**Offset-based** (legacy — older endpoints):

```typescript
{
  "page": number,
  "limit": number,
  "total": number,
  "totalPages": number,
  "hasMore": boolean
}
```

---

## 🔍 iOS Model Mapping

iOS uses these `Codable` structs to decode responses:

| Backend Field      | iOS Model Property | Type                     |
| ------------------ | ------------------ | ------------------------ |
| `lat`              | `lat`              | `Double`                 |
| `lng`              | `lng`              | `Double`                 |
| `placeId`          | `placeId`          | `String?`                |
| `savedAt`          | `savedAt`          | `String?` (ISO 8601)     |
| `imagekitFilePath` | `imagekitFilePath` | `String`                 |
| `sizes.thumbnail`  | `sizes.thumbnail`  | `String?` (ImageKit URL) |
| `sizes.card`       | `sizes.card`       | `String?` (ImageKit URL) |
| `sizes.gallery`    | `sizes.gallery`    | `String?` (ImageKit URL) |
| `sizes.full`       | `sizes.full`       | `String?` (ImageKit URL) |

**Key Models**:

- `SocialLocation` - for `/api/v1/users/{username}/locations`
- `MapSocialLocation` - for `/api/v1/locations/public` & `/friends`
- `LocationPhoto` - simplified photo with only `id`, `imagekitFilePath`, `isPrimary`

---

## ✅ Validation Checklist for New Endpoints

When creating a new v1 mobile endpoint:

- [ ] Use `lat`/`lng` (not `latitude`/`longitude`)
- [ ] Return `null` for missing optional fields (don't omit)
- [ ] Use `toISOString()` for all dates
- [ ] Include pagination metadata if returning arrays
- [ ] Match existing pagination structure
- [ ] Test with iOS app to verify decoding
- [ ] Document in this file

---

## 🐛 Common Mistakes

### ❌ Mistake 1: Inconsistent Coordinate Fields

```typescript
// Bug: /api/v1/users/{username}/locations used latitude/longitude
location: {
  latitude: save.location.lat,  // ❌ Wrong key name
  longitude: save.location.lng  // ❌ Wrong key name
}
```

**Fix**: Use `lat`/`lng` consistently

```typescript
location: {
  lat: save.location.lat,  // ✅ Correct
  lng: save.location.lng   // ✅ Correct
}
```

### ❌ Mistake 2: Omitting Null Fields

```typescript
// Don't do this - breaks iOS Codable decoding
address: save.location.address || undefined; // ❌ undefined becomes omitted
```

**Fix**: Always explicitly return `null`

```typescript
address: save.location.address || null; // ✅ Correct
```

### ❌ Mistake 3: Date String Formats

```typescript
savedAt: save.savedAt.toString(); // ❌ Wrong - returns JS date format
```

**Fix**: Use ISO 8601

```typescript
savedAt: save.savedAt.toISOString(); // ✅ Correct
```

---

## 📚 Related Documentation

- [iOS App Models](../../fotolokashen-ios/fotolokashen/fotolokashen/swift-utilities/Models/)
- [Prisma Schema](../../prisma/schema.prisma)
- [Social Features API](./SOCIAL_FEATURES_API.md)
- [Photo Upload API](./PHOTO_UPLOAD_API.md)
