# Database Schema Decisions

**Last updated:** December 28, 2026, 2:34 PM EST

**Status:** Decisions are being recorded; no schema changes implemented.

## How to use this document

Review one table at a time. In **Your decision**, replace `Pending` with
`Keep`, `Remove`, `Consolidate`, or `Discuss`, and add context in **Your notes**.
You can also write questions or alternative ideas in the notes. Recommendations
are proposals, not decisions.

- **Keep:** Retain the field or table, possibly with the noted refinements.
- **Remove:** Remove it once dependencies and any data are addressed.
- **Consolidate:** Move or combine its purpose with another field or table.
- **Discuss:** Decide its purpose or behavior before choosing.

Technical fields and relationships are included so the review is complete;
their recommendations explain what functionality depends on them. A decision
to remove or consolidate a field still requires a migration and compatibility
plan for the web app, iOS, existing data, and privacy rules.

The reviewed [Location spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20Location_Table.csv)
records the current Location decisions. The original
[spreadsheet](DATABASE_SCHEMA_DECISIONS.csv) is an earlier snapshot; these
files do not synchronize automatically.

Authorization infrastructure tables can be skipped during the field-by-field
review unless an obvious problem is identified. Team and
project membership remain in scope because they define product collaboration.
Skipping review is not confirmation that those infrastructure tables have
been audited or are free of issues.

Defer the email record tables (`EmailLog`, `EmailWebhookEvent`,
`EmailSuppression`, `InboundEmail`, and `InboundEmailAttachment`) for now.

Team and project decisions are paused while location details and the proposed
site assessment are reviewed.

## Team, group, and project

- **Team:** people collaborating.
- **Group:** locations organized together.
- **Project:** production work that may involve a team and multiple locations.

Keep the ability to group locations. Whether `groupId` remains on `Location`
or moves to a linking table remains open. Admin-only creation, editing, and
removal of permanent locations is a desired rule, not currently enforced.
As of December 28, 2026, 2:34 PM EST, only admins may change the
`isPermanent` status through the location APIs; restricting edits or removal of
the entire permanent location remains separate work.

### Team and project membership

Keep separate team and project membership tables. Both use two predefined
roles: **Admin** and **Crew**. The team or project creator is an Admin in
that space; its Admins can invite members, and its Crew can view.

Membership and roles are scoped independently. Team membership alone does
not grant project access; a project can include team members or outside
collaborators. Removing someone from a team does not automatically revoke
a separate project membership; admins must also remove that grant.

These are design decisions, not implemented permissions. Additional role
capabilities, invitation details, project ownership transfer, and account
deletion behavior remain to be defined. The current schema does not yet have
a `Team` entity and the existing team membership model needs redesign.

## 1. Location (`locations` table)

**Your table decision:** Keep
**Your notes:**

This table stores a location's identity, coordinates, descriptive information,
and production-related notes. Location creation currently creates a new record;
the same physical place is not necessarily a single shared database record.
Personal preferences and visibility are stored separately in `UserSave`, which
will be reviewed later.

Source: [Location model](../../prisma/schema.prisma).

### Stored fields

| Field | Current purpose   | Recommendation    | Your decision | Your notes    |
| ---   |       ---         |       ---         |       ---     |       ---     |
| `id` | Unique database identifier for a location. | Keep; other records refer to it. | Keep |  |
| `placeId` | External place identifier, currently required when creating a location. | Keep for compatibility; discuss allowing locations without an external place ID. | Keep | This placeId is from Google or Apple maps. I feel keeping it makes sense. |
| `name` | Location name. | Keep. | Keep |  |
| `address` | Formatted address. | Keep; useful for display even when individual address components are missing. | Keep |  |
| `lat` | Latitude used to locate the site on a map. | Keep. | Keep |  |
| `lng` | Longitude used to locate the site on a map. | Keep. | Keep |  |
| `type` | Location category. | Keep; review allowed categories separately. | Keep |  |
| `rating` | Rating associated with the location. | Discuss what it represents before deciding whether it overlaps with a personal rating. | Remove | This is also part if the location details UI, but it can be removed. |
| `createdBy` | Identifies the user who created the location. | Keep as creator attribution; revisit ownership separately for teams. | Keep |  |
| `mediaDeletionPending` | Coordinates location/media deletion with photo operations. | Keep; this is a safety field, not a user-facing setting. | Keep |  |
| `lastModifiedBy` | Identifies the user who last modified the location. | Keep for attribution; revisit permissions for teams. | Keep | At a point in development an Owner will allow team members to collaborate, this will track the member that updated the infomation. |
| `lastModifiedAt` | When a user last modified the location, if recorded. | Keep initially; compare its meaning with updatedAt before consolidation. | Keep |  |
| `productionDate` | One production date associated with the location. | Keep the production date distinct from photo and creation dates. | Keep | This is meant to record when the production took place (in the past) or will take place (in the future). Essentially an easy way to tell members when we this production actually took place since that date may not match EXIF data on a photo or when the location was created in the db. |
| `createdAt` | When the location record was created. | Keep. | Keep |  |
| `updatedAt` | When the location record was last updated. | Keep. | Keep |  |
| `access` | Free-text information about accessing the location. | Consolidate into future site assessment information; preserve existing text. | Consolidate | This can move to the site assestment info or table. |
| `city` | City component of the address. | Keep for display and potential filtering. | Discuss |  |
| `entryPoint` | Free-text information about where to enter. | Consolidate into future site assessment information; preserve existing text. | Consolidate |  |
| `isPermanent` | Boolean flag named “permanent,” accepted by location APIs. | Keep; status changes are admin-only. Restrictions on editing and removing the entire permanent location remain open. | Keep | Permanent locations include headquarters, bureaus, studios, and remote offices. |
| `number` | Street number component of the address. | Keep initially; review how it is populated and displayed. | Discuss | For address fields [number, street, state, city, zipcode];  I am open to a better way to save addresses for parsing since international addresses can be significantly different than the United States. For our app we need a review on how address is displayed, filtered and searched across Web/iOS. This is significant. Orginaily these fields were created to help with app search and filtering.  When searching a knowledge base I believe the more important data points are city/state/zipcode, gps (to quickly find a place near a users current location) rather than street number, street name.  The map with markers also helps search. |
| `parking` | Free-text parking information. | Consolidate into the proposed site assessment parking description; preserve existing text. | Consolidate | Move this to parking/site assesment |
| `productionNotes` | Free-text description of the location. | Keep initially; distinguish general scouting notes from project-specific or team-private notes. | Keep | Overall production notes/description. |
| `details` | Free-text description of the location. | Keep; clarify how it differs from production notes. | Remove | This field was a production error,I believe, we should keep Production Notes as an Overall Note for the location. Details should probably be removed since we are creating new more specfic site assesment table. |
| `state` | State or region component of the address. | Keep for display and potential filtering. | Discuss |  |
| `street` | Street component of the address. | Keep initially; review how it is populated and displayed. | Discuss |  |
| `zipcode` | Postal code component of the address. | Keep initially; consider a more internationally general name later. | Discuss |  |
| `bestTimeOfDay` | Free-text preferred time to use or photograph the location. | Keep; consider placing it with future lighting/site assessment information. | Consolidate | Move this to the lighting/site assesment |
| `contactPerson` | Name of one location contact. | Consolidate into multiple contact records; migrate existing names and phone numbers together. | Consolidate | Move to contact records |
| `contactPhone` | Phone number for the single location contact. | Consolidate into contact records; preserve as text and keep private by default. | Consolidate | Move to contact records |
| `indoorOutdoor` | Whether the location is indoors, outdoors, or both. | Keep; allow unknown when not assessed. | Keep |  |
| `operatingHours` | Free-text hours of operation. | Keep; consider placing it in site assessment information. | Consolidate | Move to Site Assesment |
| `permitCost` | Optional permit cost stored as a floating-point number. | Keep as a whole number; decide currency and whether cost varies by project or date. | Discuss | Keep as a whole number; show conditionally when a permit is required. Consider moving to site assessment. |
| `permitRequired` | Whether a permit is required; currently defaults to false. | Keep the capability; distinguish unknown from no. | Discuss | Keep but consider moving to site assesment. |
| `restrictions` | Free-text location restrictions. | Keep; consider whether specific restrictions are private or project-specific. | Discuss | Keep but consider moving to site assesment. This is for location specfic restrictions. |
| `groupId` | Optional link to one location group. | Keep grouping; decide whether its relationship should move to a separate table. | Discuss | Keep the ability to group locations. Groups organize locations; teams are people collaborating; projects represent production work. Whether groupId stays here or moves to a linking table remains open. |

### Proposed field

| Field | Purpose | Decision | Notes |
| --- | --- | --- | --- |
| `tags` | Shared tags describing the location. | Keep | Not currently on `Location`; move tagging from `UserSave`. Only authorized collaborators should edit shared tags. Review existing personal tags and privacy before migration. |

### Relationships

These are Prisma relationships rather than additional columns on `locations`;
`creator`, `lastModifier`, and `group` use the corresponding stored IDs above.

| Relationship | Current purpose | Recommendation | Your decision | Your notes |
| --- | --- | --- | --- | --- |
| `contacts` | Links to location contact records. | Keep the capability; reconcile with contactPerson and contactPhone when contacts are designed. | Keep |  |
| `creator` | Links createdBy to the creating user. | Keep attribution; review deletion behavior before introducing team ownership. | Keep |  |
| `lastModifier` | Links lastModifiedBy to a user. | Keep attribution. | Keep |  |
| `photos` | Links photos to the location. | Keep. | Keep |  |
| `projectLocations` | Links locations to projects. | Keep the capability; redesign project-specific details as needed. | Keep |  |
| `savedBy` | Links personal saves and their visibility to the location. | Keep. | Keep |  |
| `group` | Links groupId to a location group. | Keep initially; review alongside groupId. | Keep |  |

### Future site needs

The [proposed SiteAssessment spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20SiteAssessment_Table.csv)
is ready for review. It describes one optional assessment per location with
text fields for lighting, power, facilities, camera, parking, lodging, access,
entry point, and operating hours. Contacts remain in `LocationContact`; general
production notes remain on `Location`. Permit and restriction placement remains
undecided. Existing values must be preserved during any migration.

## 2. UserSave (`user_saves` table)

**Your table decision:** Keep as a separate table.

A `UserSave` connects a user to a location and currently stores that user's
preferences, caption, tags, and visibility. This is separate from the location
record. Only one save per user and location is currently allowed.

The [reviewed UserSave spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20UserSave_Table.csv)
records the field-by-field decisions. Confirmed removals are `color`,
`personalRating`, `caption`, and `visitedAt`. Move tags to `Location`; keep
favorites, visibility, and visibility concurrency protection.

When implementing caption removal, use the location title (`Location.name`)
in its place in share links. Plan for existing captions and dependent web, iOS,
and sharing interfaces before removing the field; do not silently merge
individual captions into shared production notes. Removing the color override
leaves the location-type marker color; removing personal ratings also affects
rating displays and sorting.

## 3. Photo (`photos` table)

**Your table decision:** Keep.

The [reviewed Photo spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20Photo_Table.csv)
records the field-by-field decisions. Keep photo captions and metadata; remove
photo-specific `tags` and the stored `hasGpsData` flag. Derive GPS availability
from both photo coordinates and update consumers and indexes when implementing.

## 4. LocationContact (`location_contacts` table)

**Your table decision:** Keep.

The [reviewed LocationContact spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20LocationContact_Table.csv)
keeps the existing fields and proposes `addedBy` attribution. Attribution is
optional for existing contacts; contacts remain when a user leaves a team or
their account is deleted. Account deletion clears the deleted user's
attribution. Attribution does not determine ownership or access. Contact
ownership, access, and migration still need a privacy-aware design.

## 5. LocationGroup (`location_groups` table)

**Your table decision:** Keep.

The [reviewed LocationGroup spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20LocationGroup_Table.csv)
keeps groups and their location relationships, and selects `type`, `startTime`,
`endTime`, and `coverPhotoId` for removal. Groups organize locations and are
distinct from teams and projects.

Adding a group to a project will copy links to its current locations, not the
location records. Later membership changes to the group will not automatically
change the project. Location permissions still apply. The current schema
allows each location in only one group; whether to introduce a linking table
remains open.

### UserGroupType

Remove `UserGroupType` alongside `LocationGroup.type`. The user reports that
the table is currently empty. Current group-type API routes and group creation
use it, so their dependencies must be addressed before removing the table.
General custom user fields are not planned in the near term and would require
a separate design.

## 6. Project (`projects` table)

**Your table decision:** Keep.

The [Project spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20Project_Table.csv)
records the field decisions. Keep `id`, `name`, `description`, `userId`,
`startDate`, `endDate`, `status`, `createdAt`, and `updatedAt`; add optional
`teamId`. The allowed status values will be `planning`, `active`, and
`completed`. Remove `budget` and `color`.

The web projects page is currently a placeholder, and `teamId` does not yet
exist. Ownership, access, transfer, and retention on account deletion remain
open. Project relationships, project-location, and membership tables will be
reviewed separately.

## 7. ProjectLocation (`project_locations` table)

**Your table decision:** Pending

The [ProjectLocation spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20ProjectLocation_Table.csv)
is ready for review. It links a project to existing locations and can hold
project-specific notes and a shoot date. The decision is to remove `shootDate`
and `notes`; location production dates and general notes remain separate.
Other field and relationship decisions are pending. The current schema permits
only one link per project and location. Group membership is copied as location
links, not kept in sync.

## 8. ProjectMember (`project_members` table)

**Your table decision:** Keep.

The [ProjectMember spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20ProjectMember_Table.csv)
records the table and role decisions. Other field and relationship decisions
are pending. Project ownership, invitation details, and account deletion
behavior remain to be defined.

## 9. TeamMember (`team_members` table)

**Your table decision:** Keep and redesign.

The [TeamMember spreadsheet](DATABASE_SCHEMA_DECISIONS%20-%20TeamMember_Table.csv)
is ready for field-level review. The current model links a user to an inviter,
not a team; `teamId` is a proposal and a `Team` entity does not yet exist.
Team and project memberships remain separate, with Admin and Crew roles.
