# ImageKit environment setup

**Last Updated**: 2026-12-26 19:27 EST

Set `IMAGEKIT_URL_ENDPOINT` to the account's base URL, without a
`/development` or `/production` folder suffix. Existing upload-folder
selection still follows `NODE_ENV`; Vercel Preview normally uses production
mode. Selecting a separate Preview storage folder is a separate change.

## Profile images

Avatar and banner database values may be legacy absolute URLs, external URLs,
or ImageKit paths. Application reads resolve paths against the configured
endpoint; API clients continue receiving absolute URLs. New ImageKit profile
images are stored as paths in every environment.

This version immediately writes relative paths. Before deploying it, ensure
other deployments sharing its database can read relative paths; older versions
cannot. Once relative values exist, do not roll back to an application version
that cannot read them.

## Migrate existing profile image references

This script changes database references only; it does not move or delete files.
It converts only URLs beneath the configured ImageKit endpoint, preserves
query strings and external URLs, and skips values already stored as paths.
Do not run it automatically during builds or Prisma migrations.

1. Verify that `.env.local` contains the intended database and ImageKit base
   endpoint and that no shell `DATABASE_URL` overrides it. The target label
   is an operator assertion, not proof of database identity.
2. With Node.js 22.18+ or 24, run the read-only inventory:

   ```bash
   npx dotenv -e .env.local -- node scripts/migrate-profile-images.mts --target=development
   ```

3. Review the counts and database fingerprint, and independently confirm the
   target database. After confirming the compatible app is in use, apply:

   ```bash
   npx dotenv -e .env.local -- node scripts/migrate-profile-images.mts --target=development --apply --confirm-target=<fingerprint>
   ```

4. Repeat the dry run to confirm no candidates remain. Check avatar and banner
   display, replacement, and API responses. The script conditionally updates
   each original value and reports concurrent changes instead of overwriting
   them.

For production, separately verify the connection and use
`--target=production`; never assume a Preview database is isolated. The
fingerprint identifies a database endpoint and name, but cannot independently
prove that it is the intended environment.

