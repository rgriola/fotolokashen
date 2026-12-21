# Location Sharing: Current Implementation

**Last updated**: 2026-12-20 21:39 EST

## Public Profile Locations

The public profile page (`/[username]`) displays locations through `UserLocationsGrid`. It loads pages from `GET /api/v1/users/{username}/locations`. Public location cards with valid coordinates link to the map, which opens the matching public location's detail sheet.

The following web pages are retired and must not be used for new links:

- `/{username}/locations` - separate all-locations page
- `/{username}/locations/{locationId}` - legacy public location detail page

Their page implementations have been removed. The profile-locations API remains active because the profile grid uses it.

## Share Links

The current share flow uses expiring token URLs rather than username/location URLs:

1. `ShareLocationDialog` creates a link with `POST /api/locations/{locationId}/share`.
2. The API returns a generated `/s/{token}` URL. The token is a bearer capability; only its hash is stored.
3. Links expire after seven days. The owner can list active links with `GET /api/locations/{locationId}/share` and revoke one with `DELETE /api/locations/{locationId}/share/{shareId}`.
4. `/s/{token}` validates the link and displays the shared location when it remains valid and permitted.

The token page supplies Open Graph and Twitter metadata, including a generated preview image when the location has a primary photo. It is marked `noindex` and uses `no-referrer`.

## Retired URLs

Do not create or restore links to `/{username}/locations/{locationId}`. For new sharing, use the URL returned by the share API. For public-profile discovery, use the profile grid's map navigation. Any future iOS integration should adopt the generated share URL separately; this document does not imply that iOS has been migrated.

## Related Implementation

- `src/components/profile/UserLocationsGrid.tsx` - profile location cards and map links
- `src/lib/profile-location-navigation.ts` - map target URL construction
- `src/app/map/page.tsx` - opens the requested public location
- `src/components/dialogs/ShareLocationDialog.tsx` - share-link management UI
- `src/app/api/locations/[id]/share/route.ts` - create and list share links
- `src/app/api/locations/[id]/share/[shareId]/route.ts` - revoke share links
- `src/app/s/[token]/page.tsx` - token page and preview metadata
