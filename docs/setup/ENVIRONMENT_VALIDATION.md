# Environment Validation

**Last updated:** 2026-12-26 16:01 EST

The Zod schema in [`src/lib/env.ts`](../../src/lib/env.ts) validates environment
variables when imported, including by `next.config.ts`. It does not cover every
variable used by the application; consult the relevant feature's code for its
configuration.

## Database

Prisma reads `DATABASE_URL` directly from the environment. The validation schema
accepts it as optional, but Prisma needs it for database operations. Set it to the
appropriate Neon database for each environment. `POSTGRES_PRISMA_URL` is not a
fallback for `DATABASE_URL`.

## Email

The application uses Resend. `EMAIL_MODE=development` logs emails instead of
sending them; `EMAIL_MODE=production` requires `EMAIL_API_KEY` and
`SUPPORT_EMAIL`. Vercel deployments must use production mode. Configure
`EMAIL_FROM_ADDRESS`, and optionally `EMAIL_FROM_NAME` and `EMAIL_REPLY_TO`.

## Other validated settings

- `JWT_SECRET` must contain at least 32 characters.
- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY`,
  `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT`, and `NEXT_PUBLIC_APP_URL`
  must be configured.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are optional in the
  schema. Consult the feature
  configuration before omitting them in production.

Set secrets in local ignored environment files or the deployment platform, not
in committed documentation. For local setup, see the [README](../../README.md).
