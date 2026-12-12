# Sign-up security and deployment

Last updated: December 12, 2026, 11:13 AM EST

Registration requires an email address, username, password, an affirmative
declaration that the user is at least 18, and a Cloudflare Turnstile challenge.
The declaration is self-attestation, not age verification. Existing birthdays
are retained and remain available through existing profile APIs.

The age and terms-acceptance checkboxes share the `confirmation` style: a
44-by-44 CSS-pixel square control with a success-colored checkmark. The terms
button uses the success color when checked; its scroll requirement and disabled
states remain unchanged.

## Account-wide legal acceptance

All protected web pages now wait for authenticated account status before
mounting features. Accounts with missing or outdated acceptance are sent to
`/accept-terms`, preserving a safe internal destination, query, and fragment.
This includes profile, photo-first creation, projects, and the map.

Both Terms of Service and Privacy Policy acceptance timestamps and versions
must match `CURRENT_TERMS_VERSION` and `CURRENT_PRIVACY_VERSION` in
`src/lib/legal.ts`. The acceptance endpoint records these current versions.
Existing accounts with complete current acceptance are not prompted again.
Update the constants when publishing a new version requiring renewed consent.

Shared API authentication also rejects protected feature requests with HTTP
403 and `code: "TERMS_ACCEPTANCE_REQUIRED"`. This is not a logged-out state:
clients must keep their session and offer legal acceptance, then retry.
GET `/api/auth/me`, GET `/api/v1/users/me`, POST
`/api/onboarding/accept-terms`, DELETE `/api/auth/delete-account`, and OAuth
authorization remain available before acceptance. The GET exemption does not
permit PATCH profile updates. Public legal documents, authentication,
verification, and logout remain accessible.

The acceptance screen retains the scroll requirement and green confirmation
controls, and offers sign-out or account deletion without requiring consent.
Successful acceptance refreshes account status and returns to the intended
protected page. Failed document loading or acceptance does not unlock features.

**Native rollout:** this enforcement also applies to authenticated mobile API
requests. iOS must handle `TERMS_ACCEPTANCE_REQUIRED` as a legal-consent screen
(not an expired session), submit to the existing acceptance endpoint, refresh
GET `/api/v1/users/me`, and retry the original action. Native handling and
end-to-end iOS testing are not included in this web change; coordinate that
client update before production rollout.

Automated regressions cover missing, partial, and outdated acceptance,
method-specific API exceptions, unchanged session errors, consent recording,
safe return URLs, and withholding protected React children.
The targeted auth and affected-feature suite passes 219 tests; TypeScript
and scoped consent-code lint pass. Broader changed-route lint reports only
pre-existing warnings.
Authenticated browser validation remains pending: the available browser
automation could not mock the current-user request through the local
authentication redirect. No real account was changed by those UI probes.

## Configure Turnstile before deploying

1. Use the existing Turnstile widget; do not create a replacement. Confirm its
   permitted hostnames include the intended frontend. The approved hostnames are
   `localhost`, `127.0.0.1`, `fotolokashen.com`, `www.fotolokashen.com`,
   `merkelvision.com`, and `www.merkelvision.com`.
2. Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` to the widget's site key at build time,
   and `TURNSTILE_SECRET_KEY` to its secret in the server environment. Store
   secrets in the deployment platform; do not commit them. These are different
   keys: never put the private secret in a `NEXT_PUBLIC_` variable.
3. Set `TURNSTILE_HOSTNAMES` to a comma-separated allowlist of exact frontend
   hostnames for that deployment, without schemes, ports, paths, or wildcards.
   Local development uses `localhost,127.0.0.1`. A production deployment serving
   all approved public domains uses
   `fotolokashen.com,www.fotolokashen.com,merkelvision.com,www.merkelvision.com`;
   use a smaller list if it serves fewer domains. Production configuration must
   not include loopback hostnames.
4. Deploy and verify registration on the real deployment hostname, including
   the iOS authentication browser and the email-verification return to the app.
   The site key is compiled into the browser bundle, so rebuild after changing
   it. Check the Cloudflare dashboard and application logs if challenges fail.
   Local environment files are ignored by Git and are not deployed to Vercel;
   configure all three variables in each deployment environment. Next.js loads
   `.env.local` before `.env`, including production builds run on a developer's
   machine: override `TURNSTILE_HOSTNAMES` explicitly for those builds/runs.
   In this checkout `.env` links to `.env.local`, so both names share the same
   local settings; they cannot hold different development/production values.

The registration endpoint validates the challenge with Cloudflare Siteverify,
requires its `signup` action and an approved returned hostname, and rejects
requests if validation or configuration is unavailable. The allowlist comes from
server configuration, not the request's Host or Origin header. There is no
CAPTCHA bypass: an unconfigured deployment or a
Cloudflare outage prevents new sign-ups. Existing login is unaffected. Signup
rate limits and email verification remain in effect.

Cloudflare's dummy Siteverify keys do not return an action and use a fixed
`example.com` hostname; they therefore cannot pass this endpoint's validation.
Automated tests mock Siteverify responses;
use real non-production widget credentials to verify the complete flow. See
[Cloudflare's test-key documentation](https://developers.cloudflare.com/turnstile/troubleshooting/testing/).

## Validate the existing widget

- Load registration on an allowed hostname with real non-production credentials.
  Complete a fresh challenge and confirm a request passes the backend gate.
- Submit the same token again after at least five seconds and confirm rejection.
  Cloudflare's duplicate-token detection is eventually consistent; do not assume
  simultaneous submissions are guaranteed to reject. See
  [Siteverify validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
- Confirm a fresh challenge is obtained after a failed submission and after token
  expiry. A challenge is valid for five minutes.
- Never log keys or challenge tokens. A successful unit test or a dummy-token
  probe is not a successful live registration test.

Local live verification on December 12, 2026 confirmed a real widget token passed
the registration endpoint's action/hostname validation, then a replay after six
seconds was rejected with `CAPTCHA_INVALID`. The first request deliberately used
a reserved username and stopped at `INVALID_USERNAME`, before database creation
or email delivery. The user subsequently confirmed successful local web
registration, receipt of the verification email, explicit email confirmation,
and redirect to login. Native iOS testing remains pending.

## Verification email

Registration remains successful when the mail provider does not accept the
verification message. The browser reports that failure and offers a rate-limited
resend. A provider-accepted message is not a guarantee of delivery. Verification
links expire after 30 minutes and require an explicit confirmation to avoid
email scanners verifying accounts automatically.

## Release checks

### Account deletion

Authenticated self-deletion sends the existing security notification email only
after the deletion transaction commits. A failed send is logged and reported
through `deletionEmailSent: false`; it does not undo deletion. The success response
expires the browser authentication cookie. User deletion already cascades to
sessions, OAuth authorization codes and refresh tokens, preventing reuse.

The web UI clears the query cache and hard-navigates to
`/logout?reason=account-deleted`, showing "Your account has been deleted" rather
than the normal logout message. If notification sending fails, that screen also
shows a warning. Media removal remains queued, so neither the email nor the
confirmation screen promises that CDN cleanup has already finished.

### Remaining release validation

- Confirm the 18+ self-declaration and third-party privacy notice are appropriate
  for the jurisdictions served.
- Exercise keyboard and screen-reader access, mobile layouts, a failed/expired
  challenge, email failure and resend, and the iOS return-to-app flow.
- Monitor signup failures and challenge failures after release. If legitimate
  registration is blocked, investigate configuration/provider health or roll
  back the deployment; do not disable server-side verification.
