# Site Assessment Implementation Plan

**Last updated:** December 20, 2026, 08:49 PM EST

**Status:** Schema, compatibility bridge, and web UI implemented and tested locally.
Browser creation and live local malware-scanner validation are complete.
Physical-device testing was reported passed by the user. Preview and
Production are intentionally shared. Reconciliation is complete and the
maintenance guard has been disabled on the current deployments. The user
reported that locations load on both sites. The user deferred deployed
scanner work; it is not an assessment activation prerequisite. Assessment
reads and approved-follower access are active in Production at the user's
direction. The user's deployed web share-link test is recorded below; broader
deployed multi-account privacy verification remains outstanding.

### Location privacy ceilings: work in progress (December 20, 2026, 08:30 PM EST)

The user approved account visibility as a ceiling on location access: Private
accounts and Private locations are owner-only and cannot be shared; a Followers
Only account limits full details to approved followers. A valid link to a
non-private location on a Followers Only account can still show the existing
limited preview. Private transitions permanently revoke existing links.
Independently created records at the same place remain independent.

Implementation is under the disabled-by-default
`FEATURE_LOCATION_PRIVACY_CEILINGS` flag. Local route and concurrency tests use
synthetic accounts and a disposable loopback PostgreSQL instance; 218 focused
tests and TypeScript passed before browser testing. A local browser test found
and fixed an SQL syntax error in the enabled location-list path; a new
integration test exercises it. The owner and an approved follower opened a
restricted link into the in-app details panel and saw the synthetic contact
and lighting details.

In a visible local browser, removing the approved follower, explicitly
revoking the link, making the location Private, and making the owner account
Private each caused the open follower panel to replace those details with an
access error at its next recheck. The corresponding owner API operations
returned HTTP 200. Links revoked by each Private transition remained
unavailable after privacy was relaxed. For a Followers Only account and an
Approved Followers location, local API responses returned a limited preview
without contacts or assessment to signed-out and unrelated viewers, and full
details with a panel to the approved follower and owner.

The owner-view fix loads the creator's own saved record before enabling
owner actions. At the time of this test, it also supported links created from
another member's save; the creator-only policy below supersedes that behavior.
In the isolated browser, the owner opened the share-management dialog, edited
and saved a synthetic assessment, and deleted the synthetic location; the
edit and deletion were confirmed in the disposable database. An approved
follower saw the updated details without owner actions. Revoking the link
while the owner's panel was open hid its contents at the next recheck. The
37-test isolated privacy suite, 22 focused component and access tests,
TypeScript and targeted lint passed. The local map uses a dummy API key and
does not load.

Complete read-path coverage and deployed multi-account and iOS verification
remain open. Do not enable this flag or change Production on this basis.

The subsequent legacy secondary-save audit found that a saver's account
privacy was not consistently applied to profile and feed results or to that
saver's share links. With the flag enabled, those reads now apply both the
creator's and the saver's account ceilings. A Private saver cannot create or
resolve a link, and their Private transition permanently revokes links for
their saves without revoking the creator's separate link. The reconciliation
script also covers private or invalid saver accounts. An isolated regression
exercised flag-off behavior, link revocation, a concurrent create/transition,
and repeat reconciliation; four focused suites passed (57 tests), along with
TypeScript and targeted lint (one existing warning).

The user subsequently chose creator-only sharing for legacy records. With the
flag enabled, secondary savers cannot create links, and existing secondary-save
links cannot resolve or expose metadata or preview images. The reconciliation
script permanently revokes those links, as well as links whose recorded sharer
is not the creator. A member can still share an independently created location
at the same map place. These changes do not delete legacy saves or alter the
flag-off behavior.

### Assessment access recheck audit (December 20, 2026, 08:49 PM EST)

A direct request to the authenticated assessment recheck endpoint could return
assessment data for a Followers Only creator through the `public` source when
the viewer followed the creator. The `friend` source also failed to enforce a
legacy secondary saver's Private account ceiling. The endpoint now requires
both saver and creator accounts to be Public for public-source access, and
requires a friend-source saver to have a Public or Followers Only account (with
the existing accepted-follower relation). A focused isolated PostgreSQL
regression verified these denials and allowed eligible follower access; all
40 tests in the privacy integration suite, TypeScript, and targeted lint passed.
This keeps account-ceiling enforcement behind the feature flag; no Production
settings or shared data were changed.

Before any activation, establish a maintenance window covering **all**
deployments and background writers that share the database. Drain old
instances and block old clients or writers that could create links or change
visibility without the new transaction rules. With those writes still blocked,
review and run `scripts/reconcile-private-location-shares.sql` against the
intended database; it permanently revokes links for private or invalid
visibility, missing creator saves, secondary saves, and non-creator sharers.
A synthetic isolated test confirmed its expected output and idempotence; it has
not been run on a shared database.
Verify that no such active links remain, then activate only after all serving
instances use the new code and enforce the flag. Keep the write guard in place
until that is confirmed. Older or flag-off writers after reconciliation can
create links that later revive, so a mixed-version rollout or rollback is not
safe without restoring the maintenance guard and repeating reconciliation.
Revoked links cannot be restored by relaxing privacy or rolling back code.

ImageKit unsigned URL restriction remains disabled and is a separate rollout:
application authorization alone cannot guarantee photo confidentiality.
Already-issued signed URLs may work until expiry, and downloaded data cannot be
recalled. The user has not authorized changing ImageKit or activating this flag.

### User-reported Production share-link test (December 20, 2026, 07:06 PM EST)

The user tested the web app with two accounts on separate computers, before,
during and after follow changes. These are user observations, not independent
API or browser verification:

- Public links showed the full public page without contacts to a signed-in
  member before following, while a request was pending, and after the
  creator approved the viewer. A Public link also showed the full page
  without contacts to a member followed by the owner.
- Signed-out viewers saw a redacted preview for Public, Approved Followers and
  Private links; the Private link offered sign-in.
- An Approved Followers link showed a redacted preview to a signed-in member
  not followed by the link owner, and to a member followed by the owner.
  A Private link also showed a redacted preview to the latter member.
- The user confirmed that, after the location creator approved the viewer's
  request, an Approved Followers link showed full details including contacts.

The user confirmed that the Public-link and Approved Followers tests used the
same location with contacts. Missing contacts on the Public link after creator
approval warrant investigation: the current access code permits contacts for
an approved follower when the creator's save is public. Do not treat this
observation alone as a confirmed defect; link context, active account and
runtime responses have not been independently checked.

The user also observed that follow requests required a manual refresh to
appear for the approver, and that the visibility Save button was below the
viewport and its required use before creating a link was not obvious. The
user asked to leave request-refresh work until after the share-link review.

This report does not establish a complete post-removal or open-view revocation
test, API payload inspection, iOS behavior, or other location read paths.
Link ownership and location creation can differ: creator visibility and the
viewer's relationship to the creator govern access. A redacted bearer-link
preview still exposes the title, address, production notes and primary photo;
it is not a private or empty page.

### Isolated approved-follower verification (December 19, 2026, 01:05 PM EST)

With the user's choice of isolated testing, all 51 tests in the follow-request,
site-assessment and location-visibility PostgreSQL integration suites passed.
The tests used synthetic accounts and three disposable loopback databases,
each initialized with all ten repository migrations. They cover pending,
approved, rejected, cancelled and removed follows; access to assessments,
contacts, saved locations and shares; and legacy compatibility. The
follow-request and visibility suites exercise route handlers with test sessions;
the assessment suite mocks authentication. The temporary server and databases
were removed after testing.

This was not a deployed multi-account or browser test. No Production or Preview
data, settings, or deployments were changed during this verification.

### Production approved-follower activation (December 19, 2026, 12:58 PM EST)

The user approved activation in Production and chose not to address older
Preview deployments as part of this step. Both `FEATURE_FOLLOW_APPROVAL` and
`FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS` were set to `true` for Production,
and the existing Production source, commit `139585b6`, was redeployed.
Production deployment `dpl_AefMYq9FtEfckngJq86QA8QZbkxv` is ready and serves
`fotolokashen.com`.

An authenticated Production check returned
`visibilityPolicy: "approved_followers"`; the follow-request list returned
HTTP 200. The location list returned HTTP 200 with
`siteAssessmentEnabled: true` and a `siteAssessment` property. No follow
request or assessment was created or modified during verification.

Existing follows remain approved; new follows require a request and
approval. These checks do not prove deployed approval, rejection, removal or
cross-account privacy end to end. The isolated privacy coverage and the
mixed-version limitations below remain relevant. Neither Preview flag
configuration nor the legal privacy policy was changed.

### Earlier production assessment and privacy readiness (December 19, 2026, 12:52 PM EST)

The user enabled assessment reads and chose to leave Production unchanged
while checks continue. An authenticated Production request to
`GET /api/locations?limit=1` returned `siteAssessmentEnabled: true` and a
location with the `siteAssessment` property. The edit form displayed the
Lighting, Power, Facilities, Camera Department and Lodging inputs. No
assessment was edited or saved during this check.

The live share-management API returned `visibilityPolicy: "people_i_follow"`.
This is the legacy policy, **not** the approved-follower policy: access to
restricted assessments and contacts can depend on whom the creator follows.
Public assessments follow the creator's public visibility. The user should not
rely on approved-follower semantics until the coordinated rollout below has
been completed and verified. Current Vercel settings list the assessment
flag for Production, Preview and Development, but neither
`FEATURE_FOLLOW_APPROVAL` nor
`FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS` is listed. An environment
setting alone does not establish an existing deployment's runtime value.
The current Production deployment was built from commit `139585b6`; Preview
runtime behavior was not verified.

A read-only check of the previously reconciled Neon main database found 69
locations, 34 assessments, zero missing assessments and zero overlap
mismatches. All ten repository migration names were recorded as applied.
This does not independently establish the live deployment's database target
or prove future consistency while writes continue. The isolated assessment
and visibility PostgreSQL suites passed 45 tests; focused form, share and
location-input tests passed 145 tests. These are not deployed multi-account
privacy or write tests.

**Mixed-version blocker:** Vercel listed 42 ready deployments during this
check, including Preview commits `3245db36` and `9c39b6fb` from before the
follow-approval implementation. The older `3245db36` follow handler directly
creates a follow. Three sampled older Preview URLs redirected anonymous
requests to Vercel Authentication; that does not prove they are unreachable
to authorized users or automation, nor identify their database targets. The
current Production commit includes the newer client-compatibility check,
but that cannot change old deployment code or configurations. A
`vercel curl` inspection unexpectedly created an automation-bypass secret;
with the user's approval it was revoked, and Vercel Authentication remained
enabled. No application write was made.

**Next coordinated rollout:**

1. Identify every reachable Production, Preview, rollback, job and direct
   database writer, its deployed revision, runtime flag values and database
   target. Agree how to stop or protect old writers; a Preview login redirect
   alone is not a complete writer inventory or drain.
2. Verify a current backup and restore plan, arrange an approved maintenance
   window and pause/drain follow writes across all identified writers.
   The existing location-write maintenance guard does not pause follow writes.
3. Coordinate deployment and flag settings so every serving follow writer
   requires approval before switching location reads to approved followers.
   Verify each active instance, the supported web and iOS clients, pending
   requests and grandfathered follows. Do not rely on an older deployment
   as a rollback target while it can create immediate follows.
4. With authorized test accounts, verify creator, admin, approved, pending,
   removed and unrelated viewers for public, follower-only and private
   locations, assessments, contacts, saved copies and existing/new share
   links. Check revocation in already-open web and iOS views. Use isolated
   fixtures unless the user approves shared-environment test writes.
5. Confirm the runtime policy is `approved_followers` and repeat consistency
   and access checks before resuming writes. Shared-environment flag changes,
   an intentional rollout deployment, reconciliation and rollback require
   separate approval. Pushing a branch may trigger an automatic Preview build.

### iOS social feed real-backend verification (December 19, 2026, 02:13 AM EST)

With synthetic accounts, a disposable local PostgreSQL database and all three
privacy flags enabled only on the local backend, an iOS simulator signed in
through the real OAuth flow. The Friends API returned the follower-only
location and its assessment before removal; after the owner removed the
viewer, a direct API check no longer returned that location. The Public API
initially returned the public location.

Two simulator UI tests opened My Spots social details. After follower removal
and, separately, after the owner changed a public save to private, the real
endpoints returned 200 and the next periodic check replaced the open detail
with "Location unavailable". The tests verified that "Saved by" disappeared.
They did not separately verify the underlying list after navigating back.

For a foreground test, the viewer opened the Friends detail, backgrounded the
app, and was removed as a follower. Returning to the app showed the Map root
instead of the previously open detail, with "Saved by" absent. This confirms
the observed screen did not retain the detail, but does **not** establish
revalidation of a detail that remains open across foreground return.
The profile foreground limitation below remains unchanged.

A separate map test enabled Friends and the server received a successful
friends-feed request, but the marker could not be located in the simulator
accessibility tree. The isolated app used a test-only Maps key. Marker
rendering, marker-detail dismissal and map foreground behavior therefore
remain unverified; this result does not establish a marker or privacy defect.
Next, verify these with an appropriately configured test map and a usable
marker interaction method. The native social payload still does not display
Site Assessment or contact details, so this is not native assessment UI parity.

These are local development checks, not a production build or deployment.
No shared database, deployment, or shared feature flag was changed. Keep the
three shared feature flags off pending the remaining verification and rollout
prerequisites.

### iOS social feed revalidation (December 19, 2026, 01:52 AM EST)

The iOS fix (`afd0e253`) makes the friends map and My Spots friends/public
feeds use the same fail-closed access state as profiles. Enabled feeds are rechecked every
30 seconds and on foreground return, and hidden on verification errors,
timeouts, or view disappearance. A map detail opened from a friend marker is
dismissed when that friend's entry disappears; a My Spots social detail is
guarded by its source feed. Matching requires both the location and the
member who saved it, so a different member's entry cannot retain the old
detail. Each feed still displays only the first page returned by the
existing API.

Seventeen focused simulator tests passed, including access-state failures,
timeouts, stale responses, source isolation, and matching a location to its
owner. These are state and build checks; the later real-backend results and
remaining map and foreground limitations are recorded above.
Details reached from map handoffs, saved locations or deep links require a
separate access audit. Native Site Assessment UI parity, production builds,
rollout and flag activation remain unverified and require separate approval.
No shared database, deployment or feature flag was changed.

### iOS profile access revalidation (December 19, 2026, 01:34 AM EST)

The iOS profile fix (`f46d5da9`) rechecks authenticated location access every 30 seconds and
is intended to recheck when the app returns to the foreground. It hides
locations after an error or 10-second verification timeout, rejects stale
responses, and dismisses an open profile-location detail when the location
is no longer available.
Revalidation cannot recall information already seen, copied, or downloaded.

Four focused Swift tests passed, including failure, timeout, and late-response
cases. An isolated simulator and local real backend with synthetic accounts
verified that removing a follower hides the location on the next periodic
check and dismisses its already-open detail. This is a local development
test, not a production build or deployment. A separate foreground-return
attempt returned to the root screen rather than the open profile, so it did
not verify revalidation of an already-open profile after resuming.

**Remaining release blocker:** this earlier change covered the profile and
details opened from it only. The subsequent feed changes and outstanding
native verification are recorded above. Keep all three privacy,
follow-approval, and assessment flags off in shared environments pending
these checks and the other rollout prerequisites.

### iOS real-backend and revocation verification (December 19, 2026, 01:07 AM EST)

Using web `6cd8167` and iOS `a20786e9`, an isolated simulator signed in
through the real local web login and OAuth PKCE endpoints. With synthetic
accounts and the three privacy flags enabled only on the local backend, native
controls rejected one request, approved another, removed an existing follower,
and later created and cancelled a request. Separate checks against the local
database confirmed the resulting follow and request records.

The real backend excluded the creator-restricted site while the viewer's
request was pending, returned its assessment and contact after approval, and
excluded it and returned 404 for the viewer's saved-detail request after
removal. Fresh iOS navigation to the creator's profile also hid the site after
removal. These checks do not establish native Site Assessment UI parity: the
profile's mobile payload does not include assessment or contact details.

**Previously observed blocker:** an already-open iOS profile still showed
the restricted location name 35 seconds after the owner removed the viewer, despite the
backend denying subsequent reads. The revocation UI test timed out while
attempting a pull-to-refresh, so refresh behavior was not established. The
subsequent profile-specific fix and remaining native surface blockers are
recorded above; the web's 30-second watcher does not protect iOS.

This was a local simulator and disposable PostgreSQL test, not a production
build, deployment, or activation. No shared database or shared feature flag was
changed. Old writers and rollback paths still need coordinated follow approval.

### iOS follow controls verification (December 19, 2026, 12:35 AM EST)

An XCUITest passed on a dedicated iOS simulator using the iOS compatibility
branch at `a20786e9`, an isolated app copy and a loopback mock backend. The
test signed in through a synthetic OAuth flow, approved and rejected requests,
removed a follower, created and cancelled a pending request, and verified a
visible error after a simulated follow failure. The mock also checked the
`X-Follow-Approval: pending-v1` request header and recorded the corresponding
approve, reject and removal calls. The app source matched the feature branch;
the local backend configuration and UI test were temporary test fixtures.

This earlier test validated the native controls against mocked responses, not
an end-to-end iOS-to-web-backend flow. The subsequent local real-backend
verification and its open revocation blocker are recorded above. No shared
database, deployment, feature flag or original iOS worktree was changed.

### Browser revocation verification (December 19, 2026, 12:14 AM EST)

An isolated Turbopack development app, disposable PostgreSQL database and
headless Chrome with synthetic accounts exercised the authenticated saved
location panel and bearer-link page. Before follower removal, both displayed
the assessment and contact. After removal, the open panel hid them on its
periodic recheck; the share page returned to its limited preview after an
actual background-to-foreground tab transition. Browser back navigation also
returned to the limited share preview without the restricted fields. Blocking
the share API caused the visible details to be replaced by the verification
error. After a public assessment was made private, returning via browser
history showed a 404 without assessment or contact details. Unit tests also
cover focus failure and the persisted `pageshow` history-cache event; the
browser test did not establish that the back-forward cache was used.

The test app used local placeholder credentials and blocked external hostname
resolution. Its initial webpack run could not compile `/locations` because
the existing Joyride dependency imports React DOM exports removed in React 19;
the browser checks above used the normal Turbopack development server instead.
This is not a production-build, deployed-environment, or iOS UI verification.
Follow approval and rollback coordination remain prerequisites for activation.

### Readiness branches: access revalidation and iOS compatibility

The web rechecks open assessment and share views every 30 seconds and on
return to a visible tab. It hides details when verification fails or times out
after 10 seconds. Public assessment and share pages initially render a checking
state rather than embedding the full payload in server-rendered client props.
The anonymous share preview remains available when legal acceptance is pending.
Revalidation cannot recall information already seen, copied, or downloaded.
Access checks emit `site_assessment.access_checks` and
`site_assessment.access_check_duration_ms`.

The isolated PostgreSQL visibility, share, and watcher suites passed 41 tests;
TypeScript passed. Targeted lint reported two pre-existing warnings. An isolated
browser and database confirmed a public assessment loaded, disappeared after
visibility revocation on the periodic check, and returned after access was
restored. A simulated focus/visibility event and a stalled request exercised
the hidden and timeout states. The later browser verification above covers
cross-tab return, history, the authenticated panel, and the bearer-link UI.

The iOS compatibility branch supports pending follow requests, cancellation,
approval, rejection and follower removal; sends the pending-capability header;
and authenticates profile-location reads. Four focused simulator networking
tests passed. The simulator verifications above cover the native UI against
both a mock and the local real backend; open native revocation remains a
blocker.

Do not treat these results as release approval. All active writers and rollback
paths must enforce follow approval before enabling the three privacy, approval,
and assessment flags. Old servers can still create immediate follows. Preview
and Production share resources; no shared migration, deployment, or flag
activation was performed. These operations require separate approval.

### Approved-follower decision and implementation status

**December 18, 2026:** The user clarified that friends are people whose follow
requests the location creator approves. Eligible approved followers, the
creator, and site-wide admins may see contacts when the location is available
to them. The user chose to replace the existing "People I Follow" visibility
with approved followers and grandfather existing follow relationships as
approved. These decisions supersede conflicting follow-direction and contact
rules below.

The additive `follow_requests` table stores pending requests separately from
existing approved `user_follows`, grandfathering existing follows. The local
follow workflow now supports requesting, cancellation, approval, rejection,
and follower removal, with web controls on the followers tab and profile pages.
These changes are gated by `FEATURE_FOLLOW_APPROVAL`, which defaults off.
With the flag off, the existing endpoint continues to create follows immediately.

The local disposable PostgreSQL follow and assessment integration suites passed
15 tests. A mocked, isolated component harness was checked at 390px for request,
cancellation, approval, rejection, keyboard use, and follower-removal
confirmation; this was not a full-app or deployed test. Follow operations emit
`follow_requests.operations` and `follow_requests.duration_ms` metrics.
No shared database migration or flag activation was performed for this step.

**Approved-follower access integration (December 18, 2026, 4:13 PM EST):**
The default-off `FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS` switches the
shared assessment/contact check, profile location lists, search, photo access,
friends feed, and share resolution to viewer-follows-owner direction. With the
flag off, the existing owner-follows-viewer behavior remains. Approved
relationships use existing `user_follows`; pending requests do not grant access.
The isolated PostgreSQL assessment and visibility suites passed 39 tests,
including request, approval, follower removal, both relationship directions,
creator/admin access, contacts and assessments. The friends feed now emits
`location.friends_reads` and `location.friends_read_duration_ms`. No shared
database migration, deployment, or flag activation was performed.

**Saved-copy visibility (December 18, 2026, 4:22 PM EST):** The user chose
to hide an existing saved copy when its viewer loses access, rather than show
a preview. With the new privacy flag on, inaccessible copies are excluded
before saved-list pagination, return 404 from saved-location details, and are
removed from location-group contents and counts. Their records are not deleted;
they become visible again when access is restored. Creator and admin access is
preserved. Tests cover pending requests, both follow directions, revocation,
restoration, missing creator saves, the assessment flag, groups and pagination.
Filtering and pagination happen in PostgreSQL without sending an unbounded
list of hidden IDs to Prisma. Three local suites passed 60 tests.
The filter emits `location.saved_visibility_checks` and
`location.saved_visibility_duration_ms`. No shared database migration,
deployment, or flag activation was performed.

**Creator visibility across discovery (December 18, 2026, 4:47 PM EST):**
With the new privacy flag on, the public feed requires both the creator's and
the saver's copies to be public. The friends feed, public profile location
lists, location-based people search, and photo list additionally enforce the
creator's visibility, including when a secondary saver has made a copy public.
Profile public-location counts use the same public-only rule. Profile and
social-feed pagination apply visibility in PostgreSQL before pagination; the
results are rechecked before serialization. A saver who loses creator access
cannot mint a new share link, but can still list and revoke existing links.
Existing bearer links retain their previously approved limited-preview behavior.
Group-update responses count only currently visible locations. All of these
changes preserve legacy behavior when the flag is off.

The two disposable local PostgreSQL integration suites passed 41 tests,
including flag-off compatibility, secondary saves, missing creator copies,
public/following/private visibility, pagination, admin access, revocation and
restoration, photo access, share creation, profile counts and group updates.
TypeScript and targeted lint passed; lint reported four pre-existing warnings.
The new bounded metrics are `location.social_visibility_checks`,
`location.social_visibility_duration_ms`, `location.profile_visibility_checks`
and `location.profile_visibility_duration_ms`. No shared database migration or
flag activation was performed for this milestone. A pushed branch may trigger
a Preview build, which requires separate verification.

**Policy-aware visibility wording (December 18, 2026, 4:57 PM EST):** The
web share dialog reads the actual server policy when loading the owner's share
links. It shows "People I Follow" under the legacy policy, "Followers" if
follower access is enabled without follow approval, and "Approved Followers"
when both are enabled. The last label assumes all active deployments enforce
approval; old deployments can still bypass it. If the policy cannot be
confirmed, visibility changes are disabled rather than guessing. New web
visibility updates include the observed policy, and updated servers reject a
stale policy with a conflict. Older clients may omit the field and old servers
do not enforce it; this does not solve mixed-version rollout.

The local visibility integration and warning suites passed 40 tests, including
all policy modes and stale-write rejection. A mocked, unstyled browser harness
at 390px verified the labels, warnings, disabled unknown-policy state, and
conflict behavior; this was not a full-app or deployed test. TypeScript and
targeted lint passed with one existing warning. New metrics are
`location.share_management_reads`, `location.share_management_read_duration_ms`,
`location.visibility_updates`, and `location.visibility_update_duration_ms`.
No shared database, deployment, or feature flag was changed.

**Separate public assessment page (December 18, 2026, 5:13 PM EST):**
The user chose a separate public page for locations whose creator's save is
public, without expanding existing bearer-link previews. With
`FEATURE_SITE_ASSESSMENT_READS` on, `/s/public/[id]` displays the location
name, address, primary photo and assessment. It does not expose contacts,
secondary-saver captions, other photos or private location details. The
creator must be active and not deleted; a missing creator save or a private
or following creator save returns 404, even if another save is public.
Public profile location lists link to eligible pages only while the flag is
on. The page is dynamic, requests no indexing and inherits `/s/` no-store,
no-referrer and rate-limit rules. Previously issued bearer-link previews
remain limited, and the retired public detail routes remain retired.

The local disposable PostgreSQL visibility, share-preview, policy wording
and routing suites passed 49 tests, including access revocation and
restoration. TypeScript and targeted lint passed; existing warnings remain.
Those tests alone did not verify actual routing, response headers, browser
flow, CDN caching, or deployed behavior; see the later runtime check below.
Public-page database
reads emit `site_assessment.public_page_reads` and
`site_assessment.public_page_read_duration_ms`. No shared database, deployment,
or feature flag was changed.

**Isolated public-page runtime verification (December 18, 2026, 5:22 PM
EST):** An isolated copy of the committed app was built with Next.js
Turbopack and served in production mode against a disposable loopback-only
PostgreSQL database containing synthetic data. The build classified both
`/s/[token]` and `/s/public/[id]` as dynamic routes. HTTP checks confirmed
that a public creator save returned the assessment and a profile link,
without the fixture's contact, private details or secondary caption. Both
the public response and revoked 404 included no-store, no-referrer and
noindex headers. Changing the creator save to private produced a 404 and
removed the link from the secondary saver's profile; restoring it returned
the assessment. With the assessment flag disabled, the page returned 404
and the profile link was absent.

An anonymous browser followed the profile link to the assessment. In another
production-mode browser session, opening the profile while public, revoking
access, then selecting the link showed the 404 page. However, the local
browser reported aborted Next.js prefetch requests, so this does **not**
establish that a successfully prefetched response is invalidated on
revocation. The local-only server also produced expected fake-Maps-key,
signed-out `/api/auth/me` 401 and unavailable Vercel Speed Insights errors.
The email-development warning came from deliberately synthetic local build
settings; it is not evidence about deployed email configuration. No shared
database, deployed environment or feature flag was changed.

**Completed-prefetch revocation check (December 18, 2026, 5:29 PM EST):**
A separate headless Chrome session tested the production-mode app against a
fresh disposable loopback PostgreSQL database with synthetic data. The
creator's public profile caused two Next.js assessment-route prefetches to
complete with HTTP 200; neither response contained the assessment value.
After the creator's save was changed to private, clicking the existing link
issued a fresh RSC request and rendered the 404 page without the assessment.
The RSC navigation response itself had HTTP 200; the 404 is the rendered
result, not that response's status. Restoring public visibility returned the
assessment on a fresh direct request.

This verifies the current default profile-link prefetch flow locally; it
does not establish behavior for forced full prefetches, browser history or
previously displayed content, CDN caches, or deployments. No app code,
shared database, deployed environment or feature flag was changed.

**Combined-edit policy precondition (December 18, 2026, 5:34 PM EST):**
The location-ID PATCH now checks an explicitly supplied visibility policy
before applying a combined visibility, metadata and assessment edit. Stale
policies return 409 and invalid values return 400 without persisting any of
the changes. The dedicated visibility endpoint and the combined endpoint
share the same validation, and the web update type accepts the optional
precondition when changing visibility. Requests that omit it retain their
existing compatibility behavior.

Three targeted suites passed 64 tests using disposable local PostgreSQL
databases, including stale, invalid, matching and omitted policies, legacy
field bridging and atomic no-write behavior. TypeScript passed; targeted lint
reported 12 pre-existing warnings. Combined PATCH operations emit
`location.combined_updates` and `location.combined_update_duration_ms`.
This does not protect clients that omit the optional policy or requests served
by old deployments. No shared database, deployment or feature flag changed.

**Follow client compatibility (December 18, 2026, 10:38 PM EST):** The user
chose to block unsupported clients rather than let them mistake a pending
request for an approved follow. With follow approval enabled, new servers
require `X-Follow-Approval: pending-v1` on follow requests; unsupported
clients receive a 409 and no request or follow is created. Existing pending
requests are not changed. The web follow button supplies the header; legacy
behavior is unchanged with approval disabled. The current iOS app does not
understand pending status and silently handles follow errors, so it must be
updated and tested before enabling the flag. This capability header is not
authentication and does not protect against old servers, which can still
create immediate follows. All active writers and rollback paths need a
coordinated rollout before approval can safely be enabled.

The isolated follow and visibility integration suites passed 36 tests,
including unsupported and recognized headers, pending-request preservation,
approval, revocation and flag-off immediate follows. TypeScript and targeted
lint passed. The web button's browser interaction and deployed metrics were
not verified in this milestone. Existing `follow_requests.operations` and
`follow_requests.duration_ms` metrics include rejected compatibility checks.
No shared database, deployment or feature flag was changed.

**Isolated follow web-flow verification (December 18, 2026, 10:54 PM EST):**
A separate copy of the merged app ran with Next.js Turbopack in development
mode, a disposable loopback PostgreSQL database and synthetic users. The
three assessment, approved-follower and follow-approval flags were enabled
only in that local process.

The requester signed in and followed the creator from their profile. The
browser sent `X-Follow-Approval: pending-v1`, received 201 with pending
status and displayed "Requested (cancel)"; a reload retained that state and
the status API reported `isFollowing: false`. On the creator's Friends
followers tab, approving the request returned 200, removed it from the
pending list and displayed one follower. The test database contained one
approved follow and no pending request. After signing in again, the requester
saw "Following". Unfollowing returned the button to "Follow"; an unsupported
headerless request returned 409 and left both tables empty. A new request
could also be cancelled, and a reload showed no pending or approved follow.

This was a local development-mode browser and database check, not an iOS,
production-build, deployed or cross-deployment test. A fake Maps key produced
expected Maps errors. An initial isolated webpack run failed to compile
react-joyride against React DOM; the check above used the project's default
Turbopack instead and does not establish webpack compatibility. Feature flags,
shared databases and deployments were not changed.

**Approved-follower assessment browser check (December 18, 2026, 11:33 PM
EST):** An isolated copy of the merged app ran in Turbopack development mode
against disposable loopback PostgreSQL, with synthetic creator, viewer,
assessment, saved copies and bearer link. The three feature flags were enabled
only in that local process. A separate headless Chrome session blocked external
HTTPS requests and exercised the real web interfaces.

While the viewer's request was pending, the share page and its current DOM
contained neither the synthetic lighting value nor the contact, the share API
returned a limited preview, and the viewer's saved-location list omitted the
site. The creator approved the request through the Followers tab. On fresh
navigation, the share API returned full details, the share UI displayed the
assessment and contact, and the saved-location card and detail panel displayed
the assessment. After the creator removed the follower through the confirmation
dialog, fresh share and saved-location navigation returned to the limited
preview and hidden-card state. The database still contained both saved copies
and the assessment; no approved follow or pending request remained.

This verifies the local fresh-navigation flow, not already-rendered content,
browser history, caches, production builds, deployments, mixed versions or
iOS. It does not replace the remaining privacy audit or authorize activation.
No shared database, deployment or feature flag was changed.

This is **not a complete privacy rollout**. Further audit and end-to-end
verification of all location read/write and sharing paths is still required.
Previously issued bearer links intentionally retain their limited previews;
ImageKit's unsigned access and previously issued URLs are separate exposure
and rollout concerns. iOS wording and behavior must be updated and tested
before changing the policy. The new separate public assessment page still
requires deployed/browser and broader cache verification. Mixed-version
follow deployment compatibility and cache invalidation also remain open.

**Do not enable `FEATURE_APPROVED_FOLLOWER_LOCATION_ACCESS`,
`FEATURE_FOLLOW_APPROVAL`, or `FEATURE_SITE_ASSESSMENT_READS` yet.**
With the new flag off, `following` visibility still means people the creator
follows. Pending or removed followers are not yet guaranteed to lose access
across all location read paths. Remaining implementation must audit and align
all location, assessment, contact, profile and share read paths; update web labels; and
test both directions, revoked approval, private and public visibility, and
existing follows. Plan for older iOS clients and old deployments, whose follow
endpoint still creates relationships without approval; older clients can also
mistake a pending request for a successful follow. Do not activate the new
policy or deploy it as complete until those bypasses and the shared Preview /
Production rollout have been addressed and verified. Full-app and deployed
browser checks and iOS verification remain open. The existing GitHub workflow runs production migrations on a push
to `main`; review and approve that deployment path before merging changes.

### Revised privacy and share-link decisions

**December 17, 2026, 5:09 PM EST:** The user revised the earlier
creator/admin-only assessment-read design. These decisions are only
partially implemented, as recorded below, and supersede conflicting proposed
privacy rules elsewhere in this plan:

- The location creator's saved-copy visibility controls the assessment.
  Another person's saved-copy visibility must not broaden that audience.
  If the creator no longer has a saved copy, treat the assessment as private
  until the creator saves it again.
- A public location's assessment is available to its audience; a
  `following` location is available to people the creator follows, not
  merely people who follow the creator. A private location's full details
  are restricted to its creator and site-wide admins.
- Contacts may be shown to the creator, site-wide admins, and people the
  creator follows when the location is available to them. Other public
  viewers must not receive contacts.
- An anonymous or signed-out share-link recipient sees only the main photo,
  title, production notes, and address. A signed-in, untrusted recipient of a
  non-public location sees the same limited preview. Authenticated viewers
  otherwise receive details according to the creator's visibility and trust
  settings.
- Implement the web and API changes first, with iOS to follow separately.
  Existing iOS versions require coordinates in share responses, so the
  stricter preview may make their share links fail until the app is updated.

**Saved-location assessment reads (December 17, 2026, 5:24 PM EST):** The
authenticated saved-location list and detail APIs now check the creator's
saved-copy visibility and follow direction before including assessment
fields. Creator/admin access remains available; an absent creator save
defaults to private. The read flag remains default-off. Seven isolated local
PostgreSQL integration tests passed, including public, following, private,
missing-creator-save, admin, and flag-off cases. The tests mock authentication.

**Contact privacy (December 17, 2026, 5:36 PM EST):** Saved-location list,
detail, and group detail responses redact legacy contact name and phone unless
the viewer is the creator, an admin, or is followed by the creator and the
creator's saved-copy visibility permits access. The saved-location detail
response also redacts the creator's email for other viewers. Redaction applies
with the assessment flag on or off. Isolated database tests exercise these
paths and mock authentication; deployed behavior has not been verified.
The shared read-access check emits `location.read_access_checks` and
`location.read_access_duration_ms` instead of the earlier
`site_assessment.access_checks` and `site_assessment.access_duration_ms`.

**Share privacy (December 17, 2026, 5:49 PM EST):** The share API and web page
now serialize only the approved preview for anonymous viewers and viewers
without access. Signed-in viewers with current legal acceptance receive full
details according to the creator's saved-copy visibility; contacts remain
restricted to the creator, admins, and eligible people the creator follows.
Assessment fields are present only when the read flag is enabled. Login and
legal acceptance resume the link through session storage rather than putting
the bearer token in their URLs. The share resolver records `share.resolve` and
`share.resolve_duration_ms`. Isolated PostgreSQL tests cover real sessions,
creator versus other-saver visibility, missing creator saves, contacts, and
the disabled flag; deployed behavior has not been verified. Existing iOS
versions that expect coordinates in anonymous responses need an app update.
An isolated Next.js UI server did not respond, so browser sign-in and visual
verification remain open; the existing development server was not reused.

**Public and friends assessment display (December 17, 2026, 6:17 PM EST):**
Authenticated public and friends feeds include permitted assessment fields
when the flag is on and retain their previous shape when it is off. A
secondary saver's visibility cannot grant assessment access. The locations
detail panel and public map detail panel display the authorized assessment.
The batched read emits `site_assessment.social_reads` and
`site_assessment.social_read_duration_ms`. Local tests use disposable
PostgreSQL and mocked authentication; browser and deployed verification
remain open.

This is not a complete privacy implementation. Anonymous public-page display
and alternate full-location read paths still need implementation and
verification. Do not enable the feature or deploy this as a completed privacy
change. ClamAV remains deferred by the user; no scanner configuration change
is authorized by this decision.

### Reconciliation record

**December 17, 2026, 2:54 PM EST:** With explicit user approval, ran
`scripts/reconcile-site-assessments.sql` against Neon project
`sweet-rice-75910400`, branch `br-restless-lake-a4ye1qic`, database `neondb`,
using its verified direct endpoint. The transaction committed 33 assessment
rows. A second run committed zero changes. The subsequent aggregate check
found 69 locations, 34 assessments, zero missing assessments, and zero
overlap mismatches.

The user accepted the tested 1:08 PM local backup and the potential loss of
subsequent changes; it is not a separately verified encrypted backup.
The user confirmed that other writers were stopped, and approved deleting
older Vercel deployments. The two remaining Preview and Production deployments
returned the maintenance response after reconciliation. This guard does not
block direct database access, jobs, or other unguarded write paths.

A failed connection check exposed part of a database connection string,
including its password, in session tool output. The user chose to finish
reconciliation before rotating the credential and subsequently reported that
the password was rotated and Vercel and GitHub secrets updated. Vercel's
`DATABASE_URL` update timestamp and GitHub's production secret update were
observed, but the secret values and GitHub database target were not verified.
Do not record credentials here.

**Maintenance exit (December 17, 2026, 3:23 PM EST):** With the user's
approval, new Production and Preview deployments were created after the
configuration update. The active `fotolokashen.com` deployment is
`dpl_9xQrjLGf6FTtW4BYBCY4NDVGvKtm`; `merkelvision.com` serves
`dpl_9ymmgSJGgkqSTu7gwh7Ddj7atRSu`. Unauthenticated location-create requests
on both return `UNAUTHORIZED` instead of the maintenance response. This
confirms the guard is off, not authenticated database connectivity or
successful writes. At 3:25 PM the user reported that locations load on both
sites after signing in; successful writes have not been independently tested.

Deployment-specific scanner and privacy checks were incomplete at this point.
The user subsequently deferred scanner work and revised the privacy rules
above. Do not enable assessment reads without verifying the revised privacy
rules and obtaining approval.

**Scanner decision (December 17, 2026, 3:26 PM EST):** The user deferred
deployed scanner work. No current Vercel variables matching `CLAMAV`,
`VIRUS_SCAN`, or `FEATURE_SITE_ASSESSMENT_READS` were listed; that does not
establish the deployed runtime state. The scanner code defaults to localhost
and fail-open behavior when its respective settings are absent. No recent
photo-upload runtime logs were found, so deployed scanner availability and
actual scanning remain unverified. No test file was uploaded. Existing local
privacy integration coverage is not a substitute for the target-specific
privacy checks. The user subsequently deferred scanner work independently of
the assessment rollout. Keep assessment activation on hold until the
revised privacy rules are verified and activation is approved.

**Isolated privacy recheck (December 17, 2026, 3:28 PM EST):** The focused
creator/admin privacy integration test passed against a disposable local
PostgreSQL database with `pg_trgm`; the other five tests in the suite were
skipped by the test selector. It exercised creator, admin, other-saver,
share-link, friends/public API, and disabled-flag behavior with mocked
authentication. The temporary server and files were removed. This is not a
test of deployed authentication, real share URLs, or target-specific privacy.
The deployment-specific privacy check remains open; scanner work is deferred.

**Production read-only check (December 17, 2026, 3:43 PM EST):** After the
user signed in, `GET /api/locations?limit=1` returned HTTP 200,
`siteAssessmentEnabled: false`, and one location without a `siteAssessment`
property. No location details were recorded and no data was changed. This
confirms the flag-off response for that account and deployment only; it does
not verify flag-on privacy or the protected Preview deployment. The Preview
browser encountered Vercel authentication; the user chose to skip that check.

**Isolated compatibility recheck (December 17, 2026, 3:45 PM EST):** All six
Site Assessment PostgreSQL integration tests passed against a disposable local
database, including compatibility writes, clears, privacy, and repeatable
reconciliation. The test server and temporary files were removed. This does
not verify deployed Preview behavior or scanner availability.

### Shared-target backup and restore plan

The user chose to retain a shared Preview/Production database and production
photo storage. This section does not authorize creating a test environment,
restoring data, reconciliation, or activation.

**Local backup (December 17, 2026, 12:37 PM EST):** at the user's request,
created `neondb-backup-20261217-1203.dump` in the project root from
`merkel-vision-purple` main, `neondb`. The archive can be read by
`pg_restore`, but has not been restored into a database; dump warnings were
not retained. It is locally excluded from Git and excluded from Vercel CLI
uploads by `.vercelignore`. It does not contain ImageKit images.

**Restore test (December 17, 2026, 1:02 PM EST):** a fresh custom-format
archive, `neondb-backup-20261217-1300.dump`, was created in the project root
from the confirmed Neon main database with PostgreSQL 18.6 tools. `pg_dump`
reported no warnings. Its SHA-256 is
`ce9fb1e502841953d3b713b2ce5985148d3c716994d02bad8fce76a1f316611a`;
the file is mode `600` and excluded from Git and Vercel CLI uploads.
A baseline was captured from the same exported read-only snapshot as the dump.

A direct restore into an isolated PostgreSQL 18.6 server stopped on an
internal `pg_attver` column option emitted by the older dump tool. A
diagnostic restore of a generated SQL script, omitting 39 `pg_attver`
assignments, matched the baseline's public table inventory and counts for
users (18), locations (69), user saves (67), photos (330), assessments (1),
and migrations (9), as well as overlap counts (33 missing, zero mismatched).
This diagnostic excluded owners and grants, and did not verify migration
details, constraints, extensions, or representative application queries.
The isolated server was stopped and its temporary data removed. The original
archive was not modified.

**New restore test (December 17, 2026, 1:14 PM EST):** PostgreSQL 18.7
tools created `neondb-backup-20261217-1308.dump` from the confirmed main
database, running PostgreSQL 17.12. This archive does not contain the
problematic `pg_attver` assignments. It is mode `600`, excluded from Git
and Vercel CLI uploads, and its SHA-256 is
`9e9f52ada49c4a7ca6ad1a7f1121d26cf8165fc1f4902b9b5453bcd0a064613b`.
The dump and final direct restore reported no warnings.

The unmodified archive was restored with PostgreSQL 18.7 into an isolated
local server over a private Unix socket, with no TCP listener. Compared with
the same-snapshot source baseline, all 41 non-system table names and row
counts matched, as did public logical columns, constraints and indexes,
extension names and versions, migration records, and overlap counts
(33 missing, zero mismatched). A representative user/location join succeeded.
The comparison accounts for PostgreSQL 18's separate not-null constraint
catalog entries and excludes physical positions of dropped columns. The
temporary database was removed after testing; the existing shared PostgreSQL
service was not changed.

That test used `--no-owner --no-acl`. The subsequent test below addresses
ownership and privileges separately.

**Roles and privileges test (December 17, 2026, 1:27 PM EST):** exported
the current source roles with `pg_dumpall --roles-only --no-role-passwords`
to `neondb-roles-20261217-1319.sql` in the project root. The mode-`600`
export is excluded from Git and Vercel CLI uploads; its SHA-256 is
`2348defe85a9aebc5fc73e8a2a3639b509b6d57dcfe18c53539fc40e8930f6d6`.
It does not contain role passwords. The role export and privilege baseline
were captured after, not in the same snapshot as, the 1:08 PM database dump.

An unmodified role replay failed on both local PostgreSQL 18.6 and 17.12:
the managed grantor `cloud_admin` lacked the explicit administrator option
required by the local server. In a separate local test, nine additional
temporary grantor memberships allowed the role export to replay. Restoring
the unmodified database archive with `pg_restore --create`, ownership and
ACLs then succeeded without diagnostics. Database ownership and ACL, schema
and relation ownership and ACLs, column ACLs, default privileges, routine
ownership and ACLs, role attributes, and all original memberships matched the
later source baseline. The target additionally contained the nine bootstrap
memberships. Only one could be revoked without cascading; the other eight
remained blocked. The local test database and temporary privileges were
removed.

A further isolated PostgreSQL 17.12 test initialized the local cluster with
`cloud_admin` as its bootstrap superuser. The role export was replayed after
omitting only its duplicate `CREATE ROLE cloud_admin` statement; the original
export was not modified. The unmodified database archive then restored with
`--create`, ownership and ACLs without diagnostics. Role attributes,
memberships and grantors, database/schema/object ownership and ACLs, and
the database data and schema baseline matched, with no extra memberships.
The test database and isolated server were removed. This is a local test
procedure, not an instruction to create or alter managed Neon roles.

Role credentials, ImageKit media and deployed configuration are not in
these files. The archive and role export were captured at different times,
and are local, access-restricted copies rather than a separately verified
encrypted backup. Full application recovery remains unverified.
At the time of this backup test, reconciliation and activation remained on
hold pending recovery decisions and the other rollout gates. The later
reconciliation record above supersedes that status.

**Read-only rollout recheck (December 17, 2026, 1:39 PM EST):**

- `fotolokashen.com` serves ready production deployment
  `dpl_HXRM76nyxnmysjLSjSTpGtjhNMBE`, source `daa1c53`. The bridge
  (`abdadac`) is included, but the Maps (`b72f88d`) and live scanner
  (`273ed6d`) follow-ups are not. `merkelvision.com` serves ready preview
  deployment `dpl_BzaGpyUGVTFwWUqc5F1S9Nri4f27`, source `3838bc0`, which
  includes all three. Deployed scanner behavior and the runtime flag remain
  unverified.
- Vercel reports `production` as the project's production branch, but its
  current head `00c66cc` predates the bridge; GitHub's comparison reports it
  396 commits behind `abdadac`. The live production deployment instead came
  from `main`. A future deployment from that stale configured branch could
  reintroduce an incompatible writer. Agree on a branch/deployment strategy
  before changing settings, deploying or reconciling.
- The GitHub migration workflow triggers on `main`, not Vercel's configured
  production branch. Its latest run succeeded at `38cd506` and reported no
  pending migrations, but the workflow secret's database target is still
  unverified.
- A read-only check of the confirmed Neon main database found 69 locations,
  one assessment, 33 missing assessments and zero mismatches. All nine
  migration names and checksums match the local migration files, with no
  unresolved migration failures. These counts are point-in-time observations;
  neither they nor the active deployment prove all older writers are drained.
- The inspected application create/edit routes use the bridge; other examined
  location updates only change media-deletion or group state. This limited
  source inspection does not rule out other deployments, clients, scripts,
  jobs or direct database writers.

**Release and test-resource decision (December 17, 2026, 1:45 PM EST):**
The user wants `main` as the source for both production and preview, and
does not want to create separate ImageKit resources now. The shared database
and ImageKit storage therefore remain real production resources: preview
writes and uploads are not isolated.

Vercel still lists `production` as the production branch. Its project domain
settings associate `merkelvision.com` with `main`, while `fotolokashen.com`
has no branch-specific association. Before changing the production branch
to `main`, review how the preview domain and future preview deployments
will be assigned, as well as deployment and migration ordering. The effect
of that change on the existing preview-domain assignment has not been
verified. Do not change settings or deploy without separate approval.

**Future testing resources:** When the user is ready, plan isolated preview
database and ImageKit storage resources, including separate credentials and
verification that test writes and uploads cannot affect production. Do not
create them as part of this rollout.

**Preview and release workflow (December 17, 2026, 2:03 PM EST):** The user
selected automatic previews from `main` and deliberate manual production
deployments from `main`. Vercel has preview deployments enabled again.
Deployment `dpl_2NrPNcCtB8rT3ZVStJMeJf3BbXyL`, built from `main` commit
`0b71abc`, is ready and serves `merkelvision.com`. It uses Vercel's standard
Preview environment; no custom environment was listed when checked.

At this check, the configured production branch remained the stale
`production` branch and the live production site was still on `daa1c53`.
An automatic production deployment from that branch remains a risk, and
other branches may again create previews unless restricted. The user will
manage environment and deployment settings. The latest `main` migration
workflow succeeded, but its database target remains unverified.
Reconciliation and assessment activation are still separate decisions.

**Database recheck (December 17, 2026, 2:05 PM EST):** After the user's
manual promotion, `fotolokashen.com` served ready Production deployment
`dpl_7oD88f9dNWZEKpDF9RVMSjbMNpjH`, built from `main` commit `0b71abc`.
This includes the compatibility bridge and the Maps and scanner follow-up
code, but does not prove scanner availability or drain older writers.
One read-only aggregate query against the confirmed Neon main branch and
`neondb` found 69 locations, one assessment, 33 missing assessments, and
zero mismatches. These values can change while writers are active.

The user will manage Vercel environments; no deployment or configuration
was changed during this check. Do not reconcile until the target and current
backup remain acceptable, old writers are drained, relevant writes are
paused, and the user separately approves the operation. Feature activation
also requires separate approval.

**Temporary write guard (December 17, 2026, 2:11 PM EST; local only):**
For review, the application now checks the server-only
`LOCATION_WRITE_MAINTENANCE` setting on `POST /api/locations` and
`PATCH /api/locations/[id]`. When it is exactly `true`, those requests
return HTTP 503 with code `LOCATION_WRITE_MAINTENANCE` and
`Cache-Control: no-store` before authentication, input processing, or
writes. The setting is off when absent or any other value. It blocks all
creates and edits through those two routes, including edits unrelated to
assessments, but does not block reads. Confirm all actual client and server
writers before relying on this list.

The guard alone is **not** a complete writer pause. Previously deployed
versions, direct database connections, scripts, jobs and other endpoints can
bypass it. Vercel environment changes require a new deployment, and existing
deployments retain their own configuration. Before reconciliation, the
operator must separately identify and block or stop every such writer, cover
both Production and Preview and any reachable older deployments, drain
in-flight requests, and verify the guard and target. The existing
reconciliation transaction takes write-blocking table locks, but queued old
writers could run after commit; its locks do not replace the drain.

Local route tests cover both blocked write methods, successful reads, the
default-off behavior, and resume with the setting off. Before any use, the
user must decide how to deploy and activate the guard on both targets and
prevent bypasses. Verify the responding deployment and the specific 503
error code using non-mutating test requests, and establish recovery from
failed or partial deployment. Resume only after reconciliation and consistency
checks, using a separately approved deployment. The local code is not yet
deployed; no maintenance setting or shared database write was made.

**Photo-delete safety follow-up (December 17, 2026, 2:27 PM EST):** The
user promoted the original guard to Production; Preview also contains it.
Neither current project environment configuration listed the maintenance
setting when checked, so its deployed runtime state has not been verified.

The inspected iOS edit flow deletes selected photos before sending its
location PATCH. To avoid deleting photos when that PATCH is paused, the
local follow-up also applies the same guard to `DELETE /api/photos/[id]`.
That change blocks all explicit location-photo deletions through this endpoint
during maintenance; it is not deployed or enabled yet. It does not cover
other deletion paths, old deployments, direct database access, in-flight
requests, or background jobs. Existing privacy, backup, writer-drain, and
separate reconciliation and activation approvals remain necessary.

#### Current evidence and boundaries

- The user confirmed Neon project `merkel-vision-purple`
  (`sweet-rice-75910400`), branch `main` (`br-restless-lake-a4ye1qic`), as
  the shared Preview/Production target. Read-only checks inspected database
  `neondb`. This is a user-confirmed deployment mapping, not a
  credential-level comparison of the deployed URLs.
- Prior read-only checks found the Site Assessment migration
  completed, nine recorded migrations, 69 locations, one assessment, 33
  locations with legacy overlap data but no assessment, and zero mismatched
  assessments. These are point-in-time observations; repeat under the
  approved maintenance window before acting.
- The production web deployment observed after the user's promotion uses
  `0b71abc`, which includes the compatibility bridge and the Maps and
  scanner follow-ups. This supersedes older deployment observations below,
  but does not prove that every writer has been drained.
- The database archive passed the data, schema, ownership and ACL tests above;
  role definitions were tested from a later export without passwords. No
  complete application recovery test has been established.
  Neon listed no snapshots during the later read-only check; this does not
  establish whether an independent backup exists. Check current history limits
  and restore points when planning execution. PITR, a same-project snapshot,
  or an expiring Neon branch is not an independent backup.
- Preview and Production are intentionally shared for this rollout. Do not
  test writes or uploads as if they were isolated. A database backup does not
  include ImageKit files, Vercel settings, other services, or PostgreSQL
  cluster-wide roles; identify and protect separately any of those needed
  for full application recovery.

#### Proposed execution, requiring separate approval

1. **Agree on recovery requirements.** Name an operator and approver, choose
   an encrypted backup location outside the Neon project and repository,
   access restrictions, retention and deletion date, acceptable data-loss
   window, and an isolated restore target. Confirm its owner, cost, available
   capacity, network isolation, and access controls before provisioning.
   The requested local dump is a first copy, not a substitute for a verified
   independent backup and restore test before reconciliation.
   No credentials, connection strings, dump contents, or public download
   links belong in this document, CI output, chat, or source control. The
   archive contains sensitive application data; do not commit or log it.
2. **Prepare the maintenance window.** Verify the current deployed code and
   all web, mobile, scheduled-job, and other writers. Pause both Preview and
   Production writes and drain in-flight requests. Verify target identities
   by non-secret project, branch, and database identifiers before connecting.
   Keep writes paused through capture and baseline measurements, so the
   baseline and dump describe the same stable state. If writes cannot be
   reliably paused, stop and agree on a consistent-snapshot method instead.
3. **Capture an independent archive.** With explicit approval, use a direct
   non-pooled connection to the confirmed source and `pg_dump` custom format
   for the complete `neondb`, including schema and data. The available local
   `pg_dump`/`pg_restore` are version 18.6; verify the source and restore
   server versions and client compatibility at execution. Capture exit
   status and warnings; verify archive integrity/readability and encrypted
   storage. Record the
   non-secret backup reference, timestamp, source identifiers, tool versions,
   checksum, and operator. Do not claim that dump readability alone proves a
   restore. Independently document roles, grants, extensions, managed schemas,
   and external media/settings needed for recovery; do not silently omit
   objects or privileges to make a test pass.
4. **Capture a safe baseline and resume writes.** While writers remain paused,
   record migration names/status and aggregate counts for all application
   tables using a consistent read-only snapshot, plus the two overlap issue
   counts below. Keep sensitive contents out of logs. Record any intentionally
   excluded managed objects and why; unresolved exclusions block a complete
   recovery claim. Resume writes only after the archive and baseline are
   safely recorded. Do not assume the previous 33/0 counts are current.
5. **Restore and verify in isolation.** Only after separate target and cost
   approval, restore the archive into a new empty isolated PostgreSQL target,
   never into `main`, the shared Preview database, or an existing branch.
   Ensure no deployed app, cron job, or external side effect can reach it.
   Use compatible tooling and stop on the first restore error; avoid
   destructive `--clean` or `--create` against a shared database. Compare
   archive inventory, application schema/constraints/extensions, migration
   history, and per-table counts with the captured baseline, including the
   Site Assessment overlap counts. Test representative safe read-only app
   queries. Investigate every warning, privilege, role, or managed-schema
   incompatibility; a partial restore is not a pass. Record the target
   identifier, test time, results, unresolved items, and operator. Retain the
   test target and backup for the approved period; cleanup requires approval.
6. **Keep recovery and cutover decisions separate.** Agree on how to restore
   data and application connectivity if needed, including handling writes and
   ImageKit changes made after the backup. A database-wide restore can discard
   later work; pause writers and preserve the current state before any
   separately approved recovery. Never overwrite Production during a test.
   Before reconciliation, verify that the tested backup is within the agreed
   data-loss window and remains suitable; if not, capture and test a fresh
   backup. Recheck all deployment, writer, scanner, privacy, and count gates
   below. Reconciliation and feature activation each still require explicit
   approval.

Neon's [backup and restore guide](https://neon.com/docs/guides/backup-restore)
describes same-provider snapshots and time-limited recovery; its
[dump/restore guide](https://neon.com/docs/guides/neon-twin-full-pg-dump-restore)
documents direct connections and custom archives. PostgreSQL's
[`pg_dump`](https://www.postgresql.org/docs/17/app-pgdump.html) describes its
single-database scope, and [`pg_restore`](https://www.postgresql.org/docs/17/app-pgrestore.html)
documents stopping on errors. These references are guidance, not authorization
to run their example commands.

### Read-only preview rollout preflight

The following section records the earlier preflight as observed at that time;
the shared-target decisions and newer production deployment above supersede
its proposed isolation and older deployment assumptions.

**Decision: HOLD reconciliation and activation.** The user selected
`https://merkelvision.com/` as preview and `https://fotolokashen.com/` as
production. This phase inspected GitHub evidence, Vercel metadata, masked
configuration, and read-only application responses. No environment setting,
serving-deployment binding, scanner policy, shared data, or feature flag was
changed.

#### Verified deployment evidence

- Vercel domain settings bind `merkelvision.com` and `www.merkelvision.com`
  to the `main` preview branch. The
  [ready Preview deployment](https://vercel.com/rodczaro/fotolokashen/BzaGpyUGVTFwWUqc5F1S9Nri4f27)
  lists `merkelvision.com` and source commit
  `3838bc02089221c2ada6b39462f9399c5c6505a3` (PR #27).
  Deployment protection initially required Vercel authentication; after
  user-assisted access, the application landing and login pages loaded.
- `fotolokashen.com` and `www.fotolokashen.com` bind to Production. The
  [current ready production web deployment](https://vercel.com/rodczaro/fotolokashen/H92p2PRMJv9x3TyW73EABtGgVsUt)
  uses source commit `12c05e77e3211bb7854b6f732d4cd1439e696a5b`,
  redeployed December 13. It predates the compatibility bridge
  (`abdadac`). A newer `main` merge is therefore not evidence that the
  production website runs the bridge.
- PR #27's CodeQL and Vercel checks passed. The
  [main migration workflow](https://github.com/rgriola/fotolokashen/actions/runs/50085196403)
  succeeded for `3838bc0`: its logs report nine migrations, no pending
  migrations to apply, and an up-to-date migration history. Its target is the
  GitHub `production` environment's `DATABASE_URL` secret, whose identity was
  not inspected. This GitHub deployment status describes database migration,
  not a production web release.
- The workflow's drift step writes its result to the job summary without
  failing on detected drift. The actual summary result was not verified;
  green CI does not establish zero drift or zero assessment mismatches.
- The user reported physical-device testing **Passed**. This is user-reported
  acceptance, not an agent-executed device test or proof of the deployment's
  runtime flag, scanner operation, or database isolation.

#### Blockers and limits

1. **Database isolation is not established.** Preview project settings show
   one masked `DATABASE_URL` scoped to **All Environments**, with no
   Preview-specific override in the filtered results. The Shared tab reports
   no linked shared variables. Treat preview as potentially using the
   production database until the Neon project/branch/database identities and
   deployed configuration are explicitly verified. No secret was revealed and
   no database connection or query was made. The GitHub migration target's
   relationship to either Vercel deployment also remains unverified.
2. **Old writers remain a cutover concern.** The current production web
   source predates the bridge. If it shares the preview database, it can
   continue writing legacy fields without synchronizing assessments. Do not
   reconcile or activate against that shared target before completing the
   compatible-writer deployment, maintenance, and drain gates below.
3. **Preview uploads are not isolated by the folder helper.** The current
   `getEnvironment()` uses only `NODE_ENV`, not Vercel's Preview environment.
   Standard Preview production builds therefore select `/production/...`
   paths. A separate ImageKit account or other effective storage isolation
   was not verified. Do not perform preview upload tests until the storage
   target and exact cleanup scope are approved.
4. **Deployed scanning is unverified.** Searches of Preview project variables
   found no `CLAMAV`, `VIRUS_SCAN`, or `FEATURE_SITE_ASSESSMENT_READS`
   matches; no shared variables are linked. The current Preview source defaults to
   `localhost:3310`, scanning enabled, fail-open behavior, and assessment reads
   off. These defaults and current settings are not measurements of deployed
   scanner reachability or the deployment's environment snapshot. No live
   deployment scan or signature/updater check was performed.
5. **The runtime flag was not observed.** The shared preview browser's
   `GET /api/locations?limit=1` returned HTTP 401, including after the
   user-assisted sign-in attempt. Do not record `siteAssessmentEnabled` as
   either true or false from that response. Authenticated application access
   is still required for this check.
6. **Operational evidence is missing.** A verified target-specific backup,
   restore procedure, maintenance window, and zero missing/mismatched overlap
   counts have not been supplied or executed in this phase.

#### Next approved-work boundary

Resolve the isolation decision before any shared-data work. The recommended
next step is to approve a separate Preview Neon branch/database and isolated
upload storage, verify their non-secret identities, and establish deployed
scanner operation and an explicit failure policy. If a shared target is
intentional instead, account for the older production writer before any
cutover. Provisioning, configuration changes, production deployment,
reconciliation, and activation each require the applicable explicit approval;
none is authorized by this preflight report or its merge.

### Local malware-scanner validation

- With explicit approval, installed ClamAV through Homebrew and downloaded
  official signatures into a disposable directory. All three database digital
  signatures verified successfully. A foreground daemon listened only on
  `127.0.0.1:13310`; no startup service or application configuration was changed.
- Exercised the real scanner through the upload handler with authentication,
  database writes, and storage mocked. A real generated JPEG reached mocked
  storage only after a successful scan. The harmless standard EICAR test string,
  submitted in memory, returned HTTP 400/`SECURITY_VIOLATION`, logged the block,
  and never reached staging or storage.
- Fixed two directly observed regressions: simultaneous first requests now
  await one shared initialization promise, and unscanned fail-open uploads are
  no longer logged as clean. Existing fail-open/fail-closed settings and response
  codes are unchanged. Tests cover both policies during initialization failure
  and simultaneous first scans, including an infected result.
- Three focused suites passed (29 tests), including both live ClamAV cases and
  legacy confirmation regressions. TypeScript, targeted ESLint, and the
  production build passed. Without `CLAMAV_TEST_PORT`, the two live cases skip;
  that is not equivalent to a successful live scan.
- The signature updater emitted `NULL X509 store` messages despite a successful
  update; independent `sigtool` verification passed for every database. No TLS
  setting was weakened. Deployment updater/packaging warnings and ongoing
  signature refresh must still be checked in the intended environment.
- Stopped the temporary daemon and removed its configuration/signatures. The
  approved Homebrew package remains installed, but normal development does not
  now have an always-running scanner. Existing development services were left
  running. No CDN upload, shared database write, reconciliation, feature
  activation, or iOS change occurred.
- See [Virus Scanning Implementation](../features/virus-scanning.md) for the
  opt-in live-test command and current pipeline/failure-policy documentation.

### Maps loader and reverse-geocoding follow-up

- Replaced the competing SDK loaders with one shared `useJsApiLoader` in
  `GoogleMapsProvider`. Both photo workflows now consume its readiness/error
  context rather than injecting another script with different library options.
  Maps loading remains limited to the existing Maps layouts and does not block
  their children from rendering.
- Both photo workflows display an accessible load-error message. A consumer
  mounted without the provider now fails explicitly instead of remaining
  silently unloaded.
- Three focused regressions failed before the fix and passed afterward.
  Across the shared-loader and location-form suites, 20 tests passed.
  TypeScript and the production build passed. Targeted lint found an existing
  `handleReset` declaration-order error in the older `PhotoUploadWithGPS`
  component; the same error was confirmed on `main` and was not changed.
  Existing hook warnings also remain.
- Used normal login with a synthetic user in disposable local PostgreSQL for
  real browser checks at the approved localhost origin. GPS-photo lookup,
  no-GPS manual map selection, changing a GPS-derived location, and coordinate
  entry all resolved real street addresses, including at a 390px viewport.
  Typed assessment values survived coordinate selection.
- Cold Snap & Save loading requested one SDK bootstrap. Soft navigation through
  Map, Snap & Save, Locations, Map, and Snap & Save preserved the same SDK object
  and script, with only one bootstrap request in that document. The previous
  duplicate-load/module errors were not reproduced. Google deprecation warnings
  for legacy Marker and Autocomplete remain; replacing those APIs is separate.
- No location was saved and no photo was uploaded in this follow-up. Verified
  zero location, photo, and staged-upload rows, logged out, removed the disposable
  database and local JPEG fixtures, and restored the normal development server
  with the assessment read flag still disabled. The unrelated uploader was
  left running. No shared database, reconciliation, activation, or iOS change
  was involved.

### Creation-flow acceptance on the approved localhost origin

- Repeated creation testing at `http://localhost:3000` using the development
  server on IPv6, a disposable loopback PostgreSQL database, and a synthetic
  user. Normal development login and Google Maps loading worked without
  changing API-key restrictions. No shared database was used for test writes.
- Map-save and GPS-photo Snap & Save both created real locations with all nine
  descriptions, including multiline lighting. Real photo uploads succeeded and
  their captions were verified in the database.
- For both locations, verified exact values after reloading the edit form,
  discarded changes to all nine fields, saved changes to all nine fields, then
  explicitly cleared and reloaded all nine fields. Photo captions survived.
  Final database checks confirmed matching legacy/assessment overlap fields.
- At a 390px browser viewport, a third Snap & Save creation used a synthetic
  photo without GPS and manual map selection. Leaving all nine descriptions
  empty created no assessment row; reloading the edit form showed empty inputs.
  This is viewport coverage, not physical-device acceptance.
- Existing and newly generated bearer links omitted parking after it was
  cleared. Before clearing, the share page displayed parking but not a private
  lighting sentinel.
- Existing Google Maps loader warnings and module/geocoder errors appeared
  during the no-GPS case. Manual selection and saving still worked with the
  coordinate-address fallback; reliable reverse geocoding is not signed off
  by that result alone. The subsequent loader fix and real-address verification
  are recorded above.
- ClamAV was unavailable. Uploads followed the existing development fail-open
  behavior; no scanner setting was weakened. Successful malware scanning is
  **not** validated and remains an explicit follow-up.
- Deleted all three approved synthetic ImageKit development uploads by their
  exact verified IDs and confirmed each returned HTTP 404. Logged out the
  synthetic browser session, removed the disposable database and JPEG fixtures,
  and restored the normal development server without test overrides. The
  unrelated IPv4 uploader remained running.
- This was browser acceptance and documentation closeout, not a production-code
  change. The automated results below belong to the preceding acceptance phase.
  No shared-environment reconciliation, feature activation, or iOS change was
  performed.

### Web acceptance and rollout preparation

- Exercised the production build on a separate loopback port with synthetic
  users, sessions, and data in a disposable local PostgreSQL cluster. The
  existing development server and shared databases were not used for writes.
  Login used a seeded local session because production login correctly fails
  closed without a distributed rate limiter; login itself was not an acceptance
  target.
- Browser checks passed for assessment defaults, multiline edits, explicit
  clearing, reload, discard, and preserving untouched assessment fields during
  an unrelated production-note edit. Verified stored legacy details remained
  unchanged. The saved-location map detail panel displayed populated categories
  and omitted cleared categories, legacy details, and saved captions.
- At a 390px viewport, the detail panel fit without horizontal overflow and
  keyboard Tab moved from Lighting to Power in the edit form. This is browser
  coverage, not physical-device or screen-reader sign-off.
- With a form left open, disabling the flag caused its nested save to return
  HTTP 409 without losing typed input. After reloading, private assessment
  inputs disappeared; legacy parking remained editable and dual-written.
- A signed-out mobile-width bearer-link page displayed the latest parking
  description without private category descriptions, legacy details, or the
  saved-location caption.
- Expanded automated coverage for all five private categories, creator/admin
  reads, public/friends/share exclusion, empty creation, field limits, and
  continued legacy editing while the flag is disabled. Refreshed the older
  visibility suite's legal-acceptance fixtures, rate-limit mock, and expected
  existing share-response allowlist; no production authorization was changed.
- Nine focused suites passed (185 tests), including both real PostgreSQL
  integration suites. TypeScript, targeted ESLint, and diff checks passed.
  The read-only consistency query below was executed against the disposable
  database and reported zero missing and zero mismatched assessments.
- **Historical blocker, now resolved:** Google Maps returned
  `RefererNotAllowedMapError` on the initial isolated origin. Creation and
  uploads were subsequently exercised on the approved localhost origin as
  recorded above, without changing API-key restrictions. Physical-device
  checks remain pending.
- That initial phase did not perform external photo uploads. The subsequent
  development uploads above required separate explicit approval; neither phase
  authorizes shared-environment reconciliation, feature activation, or iOS changes.

### Web UI progress

- Added the gated assessment fields to both create workflows and editing, and
  added the private descriptions to authorized location details. Deprecated
  web displays and controls were removed without deleting stored data.
- The authenticated location list exposes `siteAssessmentEnabled` at runtime;
  forms hide the five new private inputs when the feature flag is disabled.
  POST/PATCH requests containing `siteAssessment` receive HTTP 409 while the
  flag is disabled, preventing stale forms from silently writing during rollback.
  Legacy-only writes continue through the compatibility bridge.
- Focused form and API tests and isolated PostgreSQL integration tests passed,
  along with TypeScript, the production build, and targeted lint (with existing
  warnings). Subsequent browser acceptance is recorded above; physical-device
  acceptance remains pending.
- No shared database was reconciled and no read flag was enabled. Reconciliation
  and verification after draining old writers are prerequisites to enabling
  `FEATURE_SITE_ASSESSMENT_READS`; do not enable it merely by merging this phase.

### Phase 2 progress

- Added transactional legacy/assessment write compatibility, input validation,
  creator/admin reads behind a disabled-by-default feature flag, and a
  separately operated reconciliation script.
- Existing iOS writes keep their legacy request limits; the three corresponding
  nested assessment fields use the existing 200-character web limit.
- Seven focused suites passed (166 tests), including isolated PostgreSQL
  transaction, concurrent-write, privacy, and repeatable reconciliation checks.
  The production build, TypeScript, and ESLint passed; existing route lint
  warnings remain. The assessment integration suite requires `psql` and an
  explicitly configured `SITE_ASSESSMENT_TEST_DATABASE_URL` pointing to the
  disposable loopback database `fotolokashen_site_assessment_test`.
- No shared database was reconciled and no read flag was enabled. Changes to
  iOS remain a future phase.

### Phase 1 progress

- Added the assessment model and an additive migration; no legacy schema
  columns were changed.
- Applied the existing migrations and the new migration to a separate local
  PostgreSQL test database. Confirmed seeded legacy values remained unchanged,
  the database matches the Prisma schema, and migration status is current.
- Verified optional assessments, unique location ownership, foreign-key
  enforcement, and deletion behavior. Five focused assessment and location
  regression suites passed (142 tests); Prisma validation, ESLint, and
  TypeScript checks passed.
- No shared or production database was migrated. API, UI, synchronization,
  reconciliation, and iOS changes remain for later phases.

## Goal and scope

Add a simple site assessment to the web location creation, editing, and detail
experience. Keep all existing database tables and columns; the only schema
addition in this phase is `SiteAssessment` and its relationship to `Location`.
Remove web UI for fields already selected for eventual removal, without dropping
their database columns or breaking older iOS clients.

Team and project features, moving tags to `Location`, replacing contacts, and
permanently dropping legacy columns are separate future work.

### Decisions for this phase

- One optional assessment per location.
- Lighting, power, facilities, camera, parking, and lodging are optional
  free-text descriptions, not separate resource or category tables.
- Access, entry point, and operating hours are part of the assessment
  experience. Contacts remain separate in the existing `LocationContact`
  table; legacy single-contact fields remain until their own migration.
- Remove the web input/display for `Location.details`; preserve its existing
  database values unchanged and hidden on the web. Older iOS versions may still
  write it, and those values will not appear in the web UI in this phase.
  {note: we will make the same changes to iOS once we implement succesfully on Web}

- Parking notes are public on public location pages and share links, subject
  to the existing location visibility and share-link rules. The other five
  new category descriptions are not exposed through public share links.
- Do not add team/project permissions or change existing authorization rules.

## 1. Additive database design

Add a Prisma `SiteAssessment` model backed by `site_assessments`:

| Field | Proposed type and behavior |
| --- | --- |
| `id` | Integer primary key. |
| `locationId` | Required, unique foreign key to `Location`; at most one assessment per location. |
| `lighting`, `power`, `facilities`, `camera`, `parking`, `lodging` | Nullable text descriptions. |
| `access`, `entryPoint`, `operatingHours` | Nullable text descriptions. |
| `createdAt`, `updatedAt` | Creation and update timestamps. |

Add the optional one-to-one relationship on `Location`. Deleting a location
may cascade to its assessment, consistent with the assessment belonging to
that location; removing a user save must not independently delete an assessment
if the underlying location remains. Do not change the existing location/media
deletion logic as part of this design.

Use an additive Prisma migration: create the table, unique constraint, and
foreign key only. Do not drop, rename, rewrite, or alter existing columns.
`null` means no description is recorded; do not create a database row for an
empty assessment solely because a form was opened.

## 2. Existing data and compatibility

The current web and iOS APIs use `Location.parking`, `access`, `entryPoint`,
and `operatingHours`. The new table has fields with the same meanings. These
must not diverge or silently overwrite data.

### Transition and cutover

1. **Deploy the additive migration first**, without enabling the new UI.
2. Deploy compatible API writers that, for those four overlapping fields, update
   both the existing column and the corresponding assessment field in the same
   transaction. A legacy-only write updates both; a new assessment write also
   updates its legacy counterpart. If both representations are supplied with
   conflicting values, return a validation error rather than choosing silently.
   Omitted fields remain unchanged; explicit `null` or empty text clears both.
   Serialize competing writes by locking the parent location row first, use a
   consistent lock order, and update only submitted assessment fields rather
   than replacing a previously read record.
3. During a rolling deployment, keep legacy columns authoritative for those
   four fields and keep the new UI disabled. Older server instances may still
   write only the legacy columns. Do not use the assessment copy as authoritative
   until all old writers are drained.
4. With old writers drained and relevant writes briefly paused, reconcile the
   four fields from `Location` into assessments using
   [`scripts/reconcile-site-assessments.sql`](../../scripts/reconcile-site-assessments.sql).
   Verify the exact target and backup before an explicitly approved run, and
   use `psql` with `ON_ERROR_STOP=1`. The transaction takes write-blocking table
   locks, reports changed row count, verifies no mismatches, and rolls back on
   error. This requires an appropriate maintenance window; do not run it during
   normal traffic or assume the lock prevents an old server from writing after
   it is released. Create missing assessments only
   where at least one of the four legacy values exists. Reconcile only those
   four fields; never overwrite `lighting`, `power`, `facilities`, `camera`,
   or `lodging`. Record and check counts and mismatches, then resume writes
   through the compatible API. This is a data copy into the new table, **not**
   a change to the existing location columns.
5. After verification, set `FEATURE_SITE_ASSESSMENT_READS=true` for all
   serving instances, and enable the web UI only when its later phase is ready.
   The flag defaults to off; mixed versions or a rollback to old writers
   require disabling reads and another controlled reconciliation. For a location
   without an assessment, return `siteAssessment: null`. For a present record,
   each nullable field is authoritative: a null is an intentional empty value,
   not a reason to resurrect a legacy value. Continue transactional dual writes
   while old clients depend on the legacy fields.

Audit all production writers, scripts, and deployed server versions before
cutover. The compatibility bridge must cover any writer of these fields, not
just the web forms. Direct database writes or rollback to an older server can
break synchronization; block them or repeat a controlled reconciliation.
The eventual retirement of duplicate columns is a separate approved migration.

### Preferred time of day

`Location.bestTimeOfDay` is also consumed by older clients and public shares.
For this phase, keep it in its existing column and expose an existing value as
clearly labeled legacy context within the lighting section; do not silently
concatenate or overwrite it with the new lighting description. The six new
categories still each have one editable description. Decide how to consolidate
the old value only when old-client compatibility and collision handling are
addressed in a later migration.

### Details and other legacy content

- Keep `Location.details` stored and accepted by existing APIs. Remove its web
  form and detail/share-page display, but do not delete, truncate, or merge
  existing values into production notes.
- Retain `productionNotes` as the general location description.
- Preserve existing `Location.contactPerson` and `contactPhone` behavior until
  the separately planned contacts migration is ready.
- Do not move permits or restrictions in this phase; their placement remains
  undecided. [Connect permit and restriction field to the locations table]

## 3. API and access

- Extend the existing create and update routes, rather than introducing a
  second, separately authorized write path:
  [`POST /api/locations`](../../src/app/api/locations/route.ts) and
  [`PATCH /api/locations/[id]`](../../src/app/api/locations/%5Bid%5D/route.ts).
  Preserve their existing ID semantics: PATCH uses a Location ID; the existing
  detail GET and DELETE use a UserSave ID.
- Accept a typed optional `siteAssessment` object. Reuse shared Zod validation
  and existing input sanitization. Validate submitted text before writes;
  malformed or over-limit data returns HTTP 400, not truncation.
- Propose **2,000 characters** for each new non-overlapping category. Retain
  the current web limit of 200 for parking, access, and entry point, and the
  existing 500-character operating-hours limit, unless a separate compatibility
  review approves widening them. Verify iOS limits before implementation.
  Keep legacy API request limits compatible; do not truncate or reject an
  existing longer value during an unrelated edit or reconciliation.
- Preserve PATCH semantics: absent object/field means unchanged; explicit null
  or empty string clears that field. Do not accidentally create an empty
  assessment or delete unrelated descriptions.
- Create/update the location, assessment, save, visibility version, and photos
  in the existing transaction. A failed authorization, validation, photo
  association, or visibility precondition must roll back all changes.
- Preserve creator/admin edit checks, existing visibility rules, session
  validation, `private, no-store`, and existing signed-photo behavior.
  Use explicit response selections: do not include the new relationship in
  generic public/friends responses or leak it through object spreads.
- Add assessment data to authorized web reads in the shape
  `siteAssessment: { lighting, power, facilities, camera, parking, lodging,
  access, entryPoint, operatingHours } | null`. Each member is a string or
  explicit null. Limit the full assessment object to the location creator/admin
  in this phase, not everyone who can view or save a location. Publicly visible
  parking is an explicitly selected field, not the full assessment object.
  Do not expose timestamps or internal IDs unless needed.

### Sharing and mobile compatibility


- Show parking notes on public location pages and bearer-link pages. Keep
  the existing share response's `parking` field and expose the synchronized
  value; do not make a private location public without an authorized share
  link. Preserve existing visibility checks on public and friends views.
- Do **not** add lighting, power, facilities, camera, or lodging descriptions
  to public or bearer-link responses. Contacts remain excluded from bearer links.
- Existing shared `access`, `entryPoint`, `operatingHours`, and
  `bestTimeOfDay` remain exposed as today; do not broaden that allowlist.
  New private assessment categories must not be composed into those fields.
- The previous decision replaces the saved-location caption on share links
  with the location title. Keep response keys compatible for older clients;
  do not change per-photo captions.
- Preserve existing mobile v1 response shapes, `lat`/`lng`, explicit nulls,
  old request fields, and old iOS create/edit behavior. Old iOS clients do not
  gain the new six fields in this web-first phase. Verify older iOS writes to
  overlapping legacy fields update the assessment correctly through the bridge.
- Update the relevant API and sharing documentation only when behavior is
  implemented, including explicit exposure and compatibility notes.

## 4. Web forms and details

The map-save, Snap & Save, and edit workflows share
[`LocationFormFields`](../../src/components/locations/LocationFormFields.tsx)
and [`location-form-fields.ts`](../../src/lib/location-form-fields.ts).

1. Add a clearly labeled Site Assessment section with one optional textarea
   for each of the six categories. Keep access, entry point, and operating
   hours in the assessment experience without rendering duplicate inputs.
2. Wire defaults, validation, payload construction, and reset behavior through
   map save, photo-first creation, and edit. Keep existing photo and coordinate
   requirements unchanged.
3. Include all assessment changes in dirty tracking, the unsaved-changes
   summary, save-button activation, cancel/discard, and query invalidation.
4. Render populated assessment descriptions on authorized web location detail
   views; handle a missing assessment and empty fields without blank sections.
   Preserve existing access/parking information via the compatibility bridge;
   show parking on public location and share pages when present.
5. Remove `Location.details` from web create, edit, detail, and shared-page
   rendering. Do not clear the underlying value on save.
6. Remove web controls and displays for the already-selected removals:
   location/personal star ratings, saved-location caption, and visited date;
   remove the saved-marker color override in favor of the existing location-type
   color. Keep favorites and **photo captions**. Preserve all corresponding
   database fields and legacy API behavior for now. Update rating sorting and
   caption-dependent web share display without leaving dead controls.
7. Leave location tags in their current storage and UI for this phase; their
   later move to `Location` requires a separate privacy-aware migration.
8. Use the existing responsive and accessibility patterns: labels, keyboard
   navigation, error messages, Dynamic Type/browser text scaling, and semantic
   color tokens.

Audit location cards, map panels, lists, and share pages in addition to the
main form so removed values do not remain visible through another web path.
Do not remove the photo GPS indicator merely because the stored
`Photo.hasGpsData` column is a later removal candidate.

## 5. Local implementation and validation sequence

Only begin implementation after the plan is approved.

1. Confirm a **dedicated local or isolated test database**, take a restorable
   backup if it contains wanted data, and verify migration/shadow database
   targets without printing credentials. The repository's `db:migrate` and
   `db:push` scripts load `.env.local`; do not run them against an unverified
   Neon or shared database. Do not use reset or destructive push.
  [.env has the local test database ready to go.]

2. Create and inspect an additive migration, apply it only to that isolated
   database, and regenerate Prisma Client. Verify existing tables and columns
   remain intact and that the unique/FK constraints work.
3. Implement validation, the transactional bridge, cutover/reconciliation
   logic, authorized response projections, and focused tests.
4. Implement the shared form and detail changes, then test all web creation
   and edit routes, including photo-first and existing-location flows.
5. Run focused Vitest tests, including the existing location input, form,
   route, visibility, and share-link tests, plus new cases for this behavior.
   Database integration tests must use an explicitly isolated test database;
   the existing visibility suite uses `VISIBILITY_TEST_DATABASE_URL` and skips
   when it is absent. A skipped suite is not a pass.
6. Run targeted lint/type-checks and the appropriate build after the focused
   tests. Check migration status and a clean, reviewable diff.

### Acceptance checks

- Create, reload, edit, clear, and discard each assessment description in both
  creation paths and edit; no field is lost on an unrelated edit.
- Existing records with and without legacy data display correctly. Preserve
  conflicting legacy and new lighting information without concatenation or
  silent loss. Migration/reconciliation is repeatable and does not overwrite new
  categories.
- Legacy and new writes to all four overlapping fields round-trip both ways;
  test omission, explicit clears, conflicting payloads, and simultaneous writes.
- A failed visibility-version check or other transaction failure changes
  neither location nor assessment.
- Verify creator/admin authorization and unauthorized reads/writes. Public
  locations and existing/new bearer links show parking updates and clears,
  while private locations remain protected by existing visibility rules.
  Verify lighting, power, facilities, camera, and lodging do not leak through
  public/friends or bearer-link responses. Contacts must remain excluded from
  bearer links; do not broaden their other exposure.
- Confirm saved-location details/ratings/captions are hidden in web UI while
  production notes, favorites, tags, and per-photo captions continue to work.
- Verify old iOS-shaped create/edit requests and v1 response contracts.
- Confirm `Location.details` and all existing schema columns remain intact,
  including content written by old iOS clients.

## 6. Deployment and rollback

This plan does not authorize deployment. Before any shared or production
migration: confirm the target, take and verify an independent backup, approve
the rollout, deploy the additive migration before code requiring it, and
execute the compatibility cutover above. This repository's visibility
documentation warns that a push to `main` can trigger production migrations;
verify the current deployment pipeline before pushing.

If rollback is needed, disable the new UI and ensure no old writer runs while
assessment data is authoritative. New fields have no legacy equivalent and
must remain in the new table; preserve it and take a backup. Re-establish
compatibility/maintenance mode and reconcile the four overlapping fields before
allowing an older server to write. Do not drop the assessment table or silently
lose new descriptions as a rollback shortcut.

### Operator checklist (not executed against a shared environment)

Do not treat a merge or green CI as approval to activate the feature.
The existing production migration workflow runs on pushes to `main`; merging
can apply pending additive migrations, but does not reconcile data or enable
the feature flag.

1. **Finish acceptance:** browser coverage above includes both creation paths,
   reload/edit/clear/discard of all nine descriptions, photo uploads/captions,
   and absent-assessment defaults. Record the deployment, flag state, and
   isolation scope covered by the user-reported physical-mobile-browser pass
   above; plan any uncovered checks for the intentionally shared target with
   explicit approval, or use a separately approved isolated test environment.
   Verify a
   successful malware scan and repeat Maps/geocoding smoke checks on the target
   deployment. The local loader/geocoding fix is recorded above; do not treat
   fail-open uploads or coordinate fallback as evidence those services passed.
2. **Confirm privacy:** with creator, admin, other saver, and signed-out/share
   viewers, confirm only creator/admin receive the full assessment. Parking
   must follow existing public/share visibility. Verify new and existing
   bearer links after updating and clearing parking; the five private category
   descriptions and contacts must never appear in their responses.
3. **Approve the target and backup:** record environment, database/branch
   identity, deployed commit, migration status, independent backup reference,
   verified restore procedure, operator, and maintenance window. Keep
   connection strings and credentials out of this document and CI output.
   Check migration status using an explicitly supplied approved database URL,
   not the repository scripts that implicitly load `.env.local`.
4. **Drain old writers:** verify every serving instance runs the compatibility
   bridge, pause relevant writes, and drain in-flight requests and older
   deployments/jobs. A maintenance window and an explicit reconciliation
   approval are required before proceeding.
5. **Reconcile:** run the existing
   [`reconcile-site-assessments.sql`](../../scripts/reconcile-site-assessments.sql)
   using `psql -X -v ON_ERROR_STOP=1` against that verified target. It takes
   write-blocking locks. Capture the changed-row count; on any error, stop
   rather than enabling the flag. Repeat safely if needed; a second run with
   writes still paused should report zero changes.
6. **Verify before activation:** run the read-only consistency query below.
   Both issue counts must be zero. Confirm private descriptions and preserved
   legacy details were not rewritten by reconciliation.
7. **Approve activation separately:** set `FEATURE_SITE_ASSESSMENT_READS=true`
   consistently on all serving instances only after the previous gates pass.
   Confirm authenticated `GET /api/locations?limit=1` returns
   `siteAssessmentEnabled: true`, then reload forms and repeat create/edit,
   privacy, and legacy-client smoke checks before reopening writes.
8. **Rollback drill:** disabling the flag hides private inputs on reload and
   rejects stale nested writes with 409. It does not undo the database migration,
   erase descriptions, or stop legacy dual-writes. Preserve the compatibility
   bridge. Before deploying pre-bridge code, pause/drain writes and obtain a
   separate rollback/data-reconciliation approval; do not drop the new table.

The following query reads only counts, not note contents. Run against an
explicitly verified target; it does not prove that old writers are drained or
replace backup, maintenance, or approval requirements.

```sql
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

SELECT
  count(*) FILTER (
    WHERE a.id IS NULL AND (
      l.parking IS NOT NULL OR l.access IS NOT NULL
      OR l."entryPoint" IS NOT NULL OR l."operatingHours" IS NOT NULL
    )
  ) AS missing_assessments,
  count(*) FILTER (
    WHERE a.id IS NOT NULL AND (
      a.parking IS DISTINCT FROM l.parking
      OR a.access IS DISTINCT FROM l.access
      OR a."entryPoint" IS DISTINCT FROM l."entryPoint"
      OR a."operatingHours" IS DISTINCT FROM l."operatingHours"
    )
  ) AS mismatched_assessments
FROM locations l
LEFT JOIN site_assessments a ON a."locationId" = l.id;

COMMIT;
```

Final Note: all work should be on a new branch per commit, try to keep code batches smaller than normal. each commit should be a new branch.  When a phase is complete commit and push the branch, I will run the PR, CI/CD and test on device prior to next phase then we move forward. Testing is essential to prevent regression.
