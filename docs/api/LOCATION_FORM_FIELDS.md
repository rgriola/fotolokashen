# JSON location create/edit fields

**Last updated:** December 28, 2026, 1:08 PM EST

`POST /api/locations` and `PATCH /api/locations/[id]` accept the same optional
location metadata. PATCH uses the **Location ID**, not a UserSave ID.
Authentication and existing creator/admin editing permissions are unchanged.
Saved-location and group detail responses return `null` for `contactPerson`
and `contactPhone` unless the viewer is the creator, an admin, or a person
the creator follows who is permitted by the creator's saved-copy visibility.
The detail response similarly redacts the creator's email. These checks apply
even when assessment reads are disabled. Public location response allowlists
are unchanged.

| Field | Accepted value / maximum characters |
| --- | --- |
| name | Nonempty string, 50 |
| type | Optional text |
| rating | Number from 0 to 5, or null |
| productionDate | ISO calendar date or ISO datetime, or null |
| productionNotes | Text, 2000 |
| details | Text, 2000 |
| entryPoint, parking, access | Optional text |
| indoorOutdoor | `indoor`, `outdoor`, `both`, or null |
| operatingHours | Text, 500 |
| contactPerson | Text, 100 |
| contactPhone | Text, 50 (not a numeric value) |
| permitRequired | Boolean |
| permitCost | Finite nonnegative number, or null |
| restrictions | Text, 2000 |
| bestTimeOfDay | Text, 100 |
| tags | Up to 20 strings, each 1–25 characters |

Web and iOS create/edit forms do not expose `permitRequired`; existing values
are preserved. Their permit cost field requires a number from 0.00 to 99999.99
with at most two decimal places, defaults to 0.00, and has no currency symbol.
Existing null costs default to 0.00 in the editor and are saved as zero when
the permitted form is saved. Invalid legacy costs must be corrected before
saving. If iOS cannot confirm access to permit fields, it does not change them.
These are form rules: the API continues accepting its legacy nullable contract.

Production Date is a calendar day, independent of the viewer's time zone.
Clients should send `YYYY-MM-DD`. For compatibility, ISO datetimes are accepted;
their written date portion is used regardless of time or offset. The server
stores the day at midnight UTC and existing responses remain ISO timestamps.
Existing records are not automatically changed.

Omitted fields are left unchanged on PATCH. Empty strings or null clear nullable
text fields, productionDate, and indoorOutdoor. Use null to clear permitCost or
rating, false to unset permitRequired, and [] (or null) to clear tags.
Zero costs/ratings and false booleans are preserved. Name and address cannot be
cleared. Create still requires placeId, name, address, and lat/lng (legacy
latitude/longitude are also accepted).

Text lengths are checked on submitted strings before existing HTML/control/URL
sanitization; overlong text is rejected, never truncated. Invalid field values
return HTTP 400 with `VALIDATION_ERROR`, before any writes. Existing unrelated
request properties and visibility/photo handling remain supported.

## Site assessment transition

POST and PATCH also accept an optional `siteAssessment` object. Its fields
`lighting`, `power`, `facilities`, `camera`, and `lodging` accept nullable text
up to 2,000 characters; `parking`, `access`, and `entryPoint` accept up to 200,
and `operatingHours` accepts up to 500. Unknown keys and a null object are
rejected. Legacy top-level `parking`, `access`, and `entryPoint` retain their
existing unrestricted API limits; older clients are not constrained by the
new nested limits.

Omitted assessment fields do not change; null or empty text clears a field.
The four overlapping fields are written to both the legacy location columns
and assessment in the same transaction. If both representations are supplied
with different sanitized values the request fails with HTTP 400. Concurrent
writes serialize on the location and do not replace unrelated fields.

Assessment reads are disabled by default. After the rollout and reconciliation
in the [implementation plan](../planning/SITE_ASSESSMENT_IMPLEMENTATION_PLAN.md),
setting `FEATURE_SITE_ASSESSMENT_READS=true` adds `siteAssessment` to eligible
saved-location list and detail responses, as well as creator/admin create and
edit responses. A creator's public save allows assessment reads; a following
save allows people the creator follows; a private or absent creator save
restricts reads to the creator and admins. It is null when no row exists;
otherwise each field is a string or null. Authenticated public and friends
feeds include `siteAssessment` as an object or null when the flag is enabled.
The creator's visibility and follow relationship, not another saver's
visibility, determine access. With the flag off, the property is omitted.
The share endpoint has a separate preview/full response described below.
Anonymous public pages and full-location privacy across alternate read paths
are not yet complete; do not activate the flag until all paths are verified.

## Temporary share responses

`GET /api/share/[token]` returns `{ share: ... }` with `view: "preview"` for
anonymous viewers and signed-in viewers who cannot see the creator's full
location. A preview contains only `expiresAt`, `name`, `address`,
`productionNotes`, and up to one primary photo (`id`, signed `url`,
`expiresAt`, and `isPrimary`). It omits coordinates, logistics, assessments,
contacts, and other photos. A signed-in viewer with current legal acceptance
receives `view: "full"` when creator visibility permits; contact fields are
available to the creator and people the creator follows (and to admins when
privacy ceilings are disabled), and are otherwise redacted. This share-link
contact rule applies regardless of the visibility-policy flags. A viewer must
still satisfy the location and account visibility rules. `siteAssessment` is
included only when the assessment read flag is enabled. Full responses include a `panel`
projection so signed-in web viewers open the location details panel; non-owner
panels are read-only and use the same contact redaction. Missing creator saves default to
private except for the creator and site-wide admins. Auth verification failures
return 503 and required legal acceptance returns 403 rather than silently
granting full access. Share responses are private, no-store, and no-referrer.

Existing iOS versions resolve share links anonymously and require coordinates;
they may fail on the new preview until the iOS app is updated. Unsigned ImageKit
image access is still enabled and can outlast the signed URL or revoked link.

Deploy migration `20261209150000_expand_location_details` before enabling longer
details submissions. It only widens locations.details from VARCHAR(500) to
VARCHAR(2000); productionNotes already uses unrestricted PostgreSQL text.
Migration execution is a separate deployment step.

## Web form maintenance

Map save, Snap & Save, and Edit Location all render
`src/components/locations/LocationFormFields.tsx` inside their own React Hook Form
provider. Common validation and defaults live in `src/lib/location-form-fields.ts`;
create-only coordinates/identifiers and edit-only identifiers remain separate.
Update shared field layout, label spacing, counters, and error styling there,
not independently in each workflow. Additional logistics fields are grouped in
`LocationAdditionalFields.tsx`.

The map workflow keeps photos optional. Snap & Save still requires photos and
resolves location from the first photo or a manual map selection. Both creation
flows use `saveLocationRequest`; editing retains its PATCH, discard, caption,
primary-photo, and deletion-confirmation behavior. Tags now use the same
20-tag/25-character control in all three forms (Snap & Save previously used a
separate 10-tag control).

Photo creation uses `CreateLocationWithPhoto.tsx`; the unused legacy
`PhotoLocationForm.tsx` wrapper and its obsolete upload/form types have been
removed. Active EXIF metadata types live in `src/lib/photo-utils.ts`, and
deferred-upload types live in `src/types/photo-cache.ts`.
