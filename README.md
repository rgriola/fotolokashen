# fotolokashen

**Last Updated**: 2026-12-28 19:35 EST
**Production**: [fotolokashen.com](https://fotolokashen.com) ✅ Live  
**Status**: Active Development - v2.0.0

Fotolokashen helps media-production professionals discover, save, and share filming locations. Location records can include coordinates, addresses, photos, production notes, contacts, and parking details, with sharing controlled by privacy settings.

The web app is the source of truth; the companion iOS app integrates selected workflows.

## 🚀 Technology Stack

### Core

- **Framework**: Next.js 16.5.0 (App Router, React 19.3.1, TypeScript 5)
- **Database**: PostgreSQL (Neon Cloud)
- **ORM**: Prisma 6.19.x
- **CDN**: ImageKit (photo storage)
- **Deployment**: Vercel
- **Authentication**: Custom JWT-based authentication
- **Monitoring**: Vercel Speed Insights

### Frontend

- **Styling**: Tailwind CSS v4
- **Components**: shadcn/ui + Radix UI primitives
- **Maps**: Google Maps JavaScript API with @react-google-maps/api
- **State Management**: TanStack Query (React Query)
- **Forms**: React Hook Form + Zod validation
- **Onboarding**: React Joyride (guided tours)

### Backend & Infrastructure

- **API**: Next.js API Routes
- **Email**: Resend API with custom HTML templates
- **Image Processing**: Sharp (server-side conversion/compression)
- **Security**: DOMPurify (XSS protection), bcrypt (password hashing), ClamAV (virus scanning)

## 📋 Prerequisites

- Node.js 22.18+ (22.x) or Node.js 24.x and npm. Vercel uses Node.js 24;
  current ESLint dependencies no longer support Node.js 20.
- PostgreSQL database (we use Neon Cloud)
- Google Maps API Key
- ImageKit account (for photo uploads)
- Resend account (for transactional emails)
- **ClamAV** (for virus scanning) - Required for production, can be disabled for local development

## 🛠️ Getting Started

### 1. Clone and Install

```bash
git clone <repository-url>
cd fotolokashen
npm install
```

### 2. Install ClamAV (Required for Production)

ClamAV provides virus scanning for all uploaded files. All 5 upload entry points (Avatar, Banner, Save Location, Edit Location, Create-with-Photo) use server-side virus scanning.

**macOS:**

```bash
brew install clamav
brew services start clamav
```

**Linux (Ubuntu/Debian):**

```bash
sudo apt install clamav clamav-daemon
sudo systemctl start clamav-daemon
```

**To disable virus scanning** (local development only):

```bash
# Add to .env.local - NOT for production
DISABLE_VIRUS_SCAN="true"
```

### 3. Environment Setup

Create a `.env.local` file in the root directory:

```bash
# Database
DATABASE_URL="postgresql://..."

# Authentication — must be at least 32 chars, no fallback in production
JWT_SECRET="your-secret-key-min-32-chars"

# Google Maps
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY="your-google-maps-key"

# ImageKit CDN
NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY="your-public-key"
IMAGEKIT_PRIVATE_KEY="your-private-key"
IMAGEKIT_URL_ENDPOINT="https://ik.imagekit.io/your-id"

# Email (Resend)
EMAIL_API_KEY="re_..."
EMAIL_MODE="development"   # Set to "production" in Vercel for real emails
EMAIL_FROM_NAME="Fotolokashen"
EMAIL_FROM_ADDRESS="noreply@yourdomain.com"
SUPPORT_EMAIL="support@yourdomain.com" # Required when EMAIL_MODE is production

# App URL
NEXT_PUBLIC_APP_URL="http://localhost:3000"

# Optional: local-network origin used only for share preview images in development.
# Use the same host and port as the iOS Debug backend.
LOCAL_SHARE_PREVIEW_ORIGIN="http://your-mac.local:3000"

# Rate Limiting (Upstash Redis — required for production brute-force protection)
# Create a free database at https://upstash.com and paste credentials here
# Without these, the rate limiter falls back to in-memory (local dev only)
UPSTASH_REDIS_REST_URL="https://your-db.upstash.io"
UPSTASH_REDIS_REST_TOKEN="your-token"

# Optional: ClamAV
CLAMAV_HOST="localhost"
CLAMAV_PORT="3310"
```

Local share links and their preview images require network access to the
development server. HTTP links are unencrypted; messaging services may not
be able to fetch local-network previews.

For profile-image rollout and migration instructions, see
[ImageKit environment setup](docs/setup/IMAGEKIT_ENV_SETUP.md).

### 4. Database Setup

```bash
# Generate Prisma Client
npm run db:generate

# Push schema to database (development)
npm run db:push

# OR run migrations (production)
npm run db:migrate
```

### 5. Run Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## 📁 Project Structure

```
fotolokashen/
├── prisma/
│   └── schema.prisma          # Database schema
├── public/                     # Static assets
├── src/
│   ├── app/                    # Next.js App Router
│   │   ├── api/               # API routes (standardized error/success patterns)
│   │   ├── map/               # Main map interface (decomposed into modules)
│   │   │   ├── page.tsx       # Map page (~800 lines, down from ~1,650)
│   │   │   ├── types.ts       # Shared map type definitions
│   │   │   ├── useMapMarkers.ts    # Marker creation & clustering
│   │   │   ├── useMapNavigation.ts # GPS, bounds, camera movement
│   │   │   ├── useGpsHandlers.ts   # GPS toggle & location tracking
│   │   │   └── MapInfoWindowContent.tsx # Info window component
│   │   ├── locations/         # Locations management
│   │   ├── search/            # User search/people page
│   │   ├── profile/           # User profile settings
│   │   ├── admin/             # Admin dashboard
│   │   └── [username]/        # Public user profiles
│   ├── components/            # React components
│   │   ├── auth/              # Authentication components
│   │   ├── locations/         # Location management
│   │   │   ├── TagInput.tsx   # Shared tag input with validation & AI suggestions
│   │   │   └── UnsavedChangesBanner.tsx # Reusable unsaved changes banner
│   │   ├── maps/              # Google Maps components
│   │   ├── onboarding/        # Tour providers
│   │   ├── panels/            # Side panels (Save, Edit, Detail)
│   │   └── ui/                # shadcn/ui components
│   ├── hooks/                 # Custom React hooks
│   ├── lib/                   # Utilities and libraries
│   │   ├── constants/messages.ts  # Centralized toast message catalog
│   │   └── __tests__/         # Unit tests (vitest)
│   └── types/                 # TypeScript definitions
├── docs/                       # Documentation
│   └── CODEBASE_REVIEW_PLAN.md # 6-phase review plan (all complete)
├── scripts/                    # Utility scripts
├── PROJECT_STATUS.md          # Current status & priorities
└── README.md                  # This file
```

## ✨ Key Features

### Authentication & Security

- Email/password registration with email verification
- Password reset with rate limiting
- JWT-based session management (7-day default, 30-day with "remember me")
- Multi-device session support (web + iOS)
- Account lockout after failed attempts
- ClamAV virus scanning for all uploads

### Location Management

- Google Maps integration with Places Autocomplete
- User-specific saved locations with personal ratings, captions, and tags
- Production date tracking for filming/shoots
- Favorite marking and categorization
- Indoor/outdoor classification

### Photo System

- Multiple photos per location
- ImageKit CDN storage with flat directory structure
- Server-side HEIC/TIFF to JPEG conversion
- EXIF data extraction (GPS, camera info)
- Browser-side format conversion for previews

### Social Features

- Follow/unfollow users
- Public user profiles with saved locations
- User search with autocomplete
- Profile privacy controls and per-location Public, Private, or People I Follow visibility

### Onboarding System

- Mandatory Terms of Service acceptance
- Guided tours for Map, Locations, and People pages
- Per-page completion tracking

### Support System

- Public support form with human verification
- Member support form (authenticated)
- Rate limiting and email notifications

### Admin Features

- User management dashboard
- Email template editor with live preview
- Device size simulation (desktop/tablet/mobile)
- Template duplication

## 🔒 Security Features

- **Authentication**: Custom JWT with secure httpOnly cookies — no fallback secret, crashes loudly if `JWT_SECRET` is missing
- **Password Security**: bcrypt hashing (10 rounds)
- **Token Security**: Verification, reset, and auto-login tokens stored as SHA-256 hashes (raw token sent by email only)
- **Email Verification**: Required, 30-minute token expiration
- **Rate Limiting**: Upstash Redis (distributed, survives serverless cold starts) — strict limits on login/reset, moderate on register, in-memory fallback for local dev
- **DB Transactions**: Location creation (Location + UserSave + Photos) wrapped in `prisma.$transaction()` — atomic, no orphaned records
- **Privacy Enforcement**: `searchByLocation()` surfaces public saves and People I Follow saves whose owners follow the viewer
- **Virus Scanning**: ClamAV integration for all file uploads
- **XSS Protection**: DOMPurify + `sanitizeUserInput()` strips HTML tags, control chars, and URLs from all free-text fields
- **SQL Injection**: Prisma ORM with parameterized queries
- **Input Validation**: Zod schemas on auth routes; centralized `VALIDATION_CONFIG` for all field limits
- **Content Security Policy**: Strict CSP headers configured in `next.config.ts`

## 🔧 Available Scripts

```bash
npm run dev          # Start development server
npm run build        # Build for production
npm run start        # Start production server
npm run lint         # Run ESLint
npm run db:generate  # Generate Prisma Client
npm run db:push      # Push schema to database
npm run db:migrate   # Run database migrations
npm run db:studio    # Open Prisma Studio
npm run db:seed      # Seed database with templates
```

## 📚 Documentation

- **[docs/TASKS.md](./docs/TASKS.md)** - Task list snapshot (last content update: 2026-05-03; verify before treating as current)
- **[docs/archive/reviews/SECURITY_REVIEW_2026-04-17.md](./docs/archive/reviews/SECURITY_REVIEW_2026-04-17.md)** - Archived full security audit
- **[docs/archive/reviews/fotolokashen_comprehensive_review_2026-04-15.md](./docs/archive/reviews/fotolokashen_comprehensive_review_2026-04-15.md)** - Archived full architecture audit
- **[PROJECT_STATUS.md](./PROJECT_STATUS.md)** - Status snapshot (last updated: 2026-05-08; verify before treating as current)
- **[docs/CODEBASE_REVIEW_PLAN.md](./docs/CODEBASE_REVIEW_PLAN.md)** - 6-phase codebase review plan (all phases complete)
- **[docs/planning/strategy/](./docs/planning/strategy/)** - Strategy and marketing direction docs
- **[Archived root-doc policy](./docs/archive/process-old/ROOT_DOC_POLICY_PROMPTS_HANDOFF.md)** - Historical root-doc and prompts-folder guidance
- **[docs/](./docs/)** - Complete documentation archive
  - `api/` - API documentation (Follow System, Search System, Mobile API Schemas)
  - `features/` - Feature specifications
  - `guides/` - Development guides
  - `deployment/` - Deployment documentation
  - `user-guides/` - End-user documentation

## 🚀 Deployment

The application is deployed to Vercel at [fotolokashen.com](https://fotolokashen.com).

### Automatic Deployment

- Push to `main` branch triggers automatic deployment
- Environment variables configured in Vercel dashboard

## 🔗 Useful Links

- [Next.js Documentation](https://nextjs.org/docs)
- [Prisma Documentation](https://www.prisma.io/docs)
- [Tailwind CSS Documentation](https://tailwindcss.com/docs)
- [shadcn/ui Documentation](https://ui.shadcn.com)
- [Google Maps API Documentation](https://developers.google.com/maps/documentation)
- [TanStack Query Documentation](https://tanstack.com/query/latest)
- [ImageKit Documentation](https://docs.imagekit.io)

---

Built with ❤️ using Next.js, PostgreSQL, and modern web technologies.
