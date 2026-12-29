# Location Sharing: Current Implementation

**Last updated**: 2026-12-21 15:34 EST

## Public Profile Locations

The public profile page (`/[username]`) displays locations through `UserLocationsGrid`. It loads pages from `GET /api/v1/users/{username}/locations`. Public location cards with valid coordinates link to the map, which opens the matching public location's detail sheet.

The following web pages are retired and must not be used for new links:

- `/{username}/locations` - separate all-locations page
- `/{username}/locations/{locationId}` - legacy public location detail page

Their page implementations have been removed. The profile-locations API remains active because the profile grid uses it.

## Public Location URLs

The detail panel offers **Copy public location URL** only when the creator's
account and their own location save are both public. This copies a normal
`/map?lat=...&lng=...&zoom=17&locationId=...` URL; it creates no share link
or access grant and does not expire. The URL itself contains the coordinates.

The map requires sign-in and preserves the destination through login. The
public lookup rechecks the creator's current visibility independently of the
paginated map feed. A location is unavailable through this URL after the
creator restricts their account or save. Sensitive contacts are returned only
when the existing shared-location trust check permits the signed-in viewer;
the URL does not grant contact access.

## Share Links

The current share flow uses expiring token URLs rather than username/location URLs:

1. The location creator can create one active link per location with `POST /api/locations/{locationId}/share`. An existing active link returns `409 ACTIVE_SHARE_LINK_EXISTS`; private locations cannot be shared.
2. The API returns a generated `/s/{token}` URL; only its hash is stored. Links expire after seven days and can be revoked sooner.
3. Public links permit signed-out access. Restricted links require a signed-in follower; under the legacy People I Follow policy, both users must follow one another. Access is rechecked when the link is opened.
4. The creator can list and revoke active links, including legacy links made by other savers. A visibility change revokes existing links; expired or revoked links do not prevent creating a replacement.

Private accounts cannot create share links, and their existing links cannot be opened. Changing an account to private revokes its existing links; changing away from private also revokes any remaining legacy links instead of reactivating them.

Public and "People I follow" links provide Open Graph and Twitter metadata, including the location name and primary photo, to anyone who has the link, including signed-out recipients. Opening a "People I follow" location still requires access. The token page is marked `noindex` and uses `no-referrer`. Until unsigned ImageKit access is disabled, an issued image URL may remain accessible after access is revoked. Messaging apps may also keep a cached preview.

_Updated 2026-12-28 21:00 EST_

Existing duplicate links remain active until revoked, expired, or a visibility change revokes them; no additional link can be created while any remain. Deploy all share and visibility writers together: older server instances can bypass the limit and revocation rules.

## Retired URLs

Do not create or restore links to `/{username}/locations/{locationId}`. Use a public map URL for normal signed-in viewing, or a generated share URL when the expiring share flow is needed. Any future iOS integration should adopt the appropriate URL separately; this document does not imply that iOS has been migrated.

## Related Implementation

- `src/components/profile/UserLocationsGrid.tsx` - profile location cards and map links
- `src/lib/profile-location-navigation.ts` - map target URL construction
- `src/app/api/locations/public/[id]/route.ts` - current public visibility and viewer-specific details
- `src/app/map/page.tsx` - opens the requested public location
- `src/components/dialogs/ShareLocationDialog.tsx` - share-link management UI
- `src/app/api/locations/[id]/share/route.ts` - create and list share links
- `src/app/api/locations/[id]/share/[shareId]/route.ts` - revoke share links
- `src/app/s/[token]/page.tsx` - token page and preview metadata
