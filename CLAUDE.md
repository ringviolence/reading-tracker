# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Reading Tracker is a full-stack Next.js 14 (App Router) application for tracking books, logging reading sessions, earning seasonal XP and levels, and collecting achievement badges. Uses TypeScript, Tailwind CSS, Prisma ORM with PostgreSQL (Neon in production), and custom session-based authentication. Deployed on Vercel.

## Commands

- `npm run dev` — Start dev server
- `npm run build` — Production build
- `npm run lint` — ESLint (not configured yet: `next lint` prompts to create a config)
- `npm run seed` — Seed database with test user (test@example.com / testpass123) and sample data
- `npx prisma migrate dev` — Run database migrations
- `npx prisma generate` — Regenerate Prisma client (also runs automatically on `npm install` via postinstall)

No test framework is configured.

### Local development database

Local dev uses a Postgres 18 server installed in this sprite (systemd service `postgresql`, listening on localhost only), not the production Neon database. `.env` (gitignored) points Prisma and Next at it:

```
DATABASE_URL="postgresql://reading_dev:reading_dev@localhost:5432/reading_tracker_dev"
```

Prisma CLI commands (`db push`, `seed`) therefore hit the local database by default. Note the seed script stores session dates at the time of day it ran, not at UTC midnight.

## Architecture

**Frontend pages** (`src/app/`): Next.js App Router with server components for data-fetching pages and `'use client'` components for interactive forms. Pages: dashboard (`/`), auth (`/login`, `/register`), books (`/books`, `/books/new`, `/books/[id]`), reading log (`/log`), badges (`/badges`), season history (`/seasons`), settings with API token management (`/settings`).

**API routes** (`src/app/api/`): Handle auth (`login`, `register`, `logout`), books (CRUD), reading sessions (logging, editing, badge awarding), API tokens, and a nightly cron (`cron/season-init`, see `vercel.json`). Books and sessions routes authenticate with `getActor(request)` from `src/lib/auth.ts`, which accepts the session cookie or an API token (see below). Token management uses `getCookieUser(request)` (cookie only).

**Business logic** (`src/lib/`):
- `auth.ts` — bcrypt password hashing, session creation/validation via HTTP-only cookies (30-day expiry), API token generation/hashing, `getActor()`
- `badges.ts` — 28 badges in 7 lines × 4 tiers (bronze/silver/gold/diamond), measured per season. `refreshSeasonProgress()` awards badges and recomputes a season's XP/level; `recalculateSeasons()` does the same with `revoke: true` (removes badges no longer earned) for every season touched by a list of dates; `summarizeSeason()` computes historical recaps on the fly
- `levels.ts` — Level curve (cumulative XP for level n = 4n² + 4n)
- `seasons.ts` — Meteorological seasons (spring Mar–May … winter Dec–Feb), keyed by UTC date
- `streaks.ts` — Reading streak calculation (consecutive days), relative to the reader's local "today"
- `dates.ts` — `todayKey(timeZone)` (server, from the `tz` cookie) and `localTodayKey()` (browser)
- `validation.ts` — Input checks shared by the books and sessions routes (genre/language lists, positive integers, `YYYY-MM-DD` dates)
- `points.ts` — Legacy points calculation, no longer used
- `db.ts` — Singleton Prisma client

**Database** (`prisma/schema.prisma`): PostgreSQL (Neon in production) with models for User, Session (auth cookie), ApiToken, Book, ReadingSession, Season, SeasonProgress (XP/level per user per season), and BadgeAward (per user per season). Requires `DATABASE_URL` environment variable (set automatically via Vercel). Path alias `@/*` maps to `./src/*`.

**Types** (`src/types/index.ts`): Shared types including `BookStatus`, `Genre` (23 genres in fiction/non-fiction/other groups), `LANGUAGES`, and genre arrays/labels (`ALL_GENRES`, `GENRE_LABELS`).

## Key Conventions

- Genre and language must be values from `ALL_GENRES` / `LANGUAGES`; the API rejects anything else, because distinct genres and languages count towards badges
- Session dates are stored as UTC midnight of the day they were read for (`YYYY-MM-DD` → `T00:00:00.000Z`). The log form sends the browser's local date
- Badge awarding happens in `POST /api/sessions` after logging. Deleting or re-dating a session, and deleting or editing a book, call `recalculateSeasons()` so badges, XP and level reflect the remaining data. The nightly cron only awards, never revokes
- Every `Book` and `ReadingSession` has `source`: `"web"` (cookie) or `"claude"` (API token), set by the server from how the request authenticated, never from the body
- Books use string status values ("READING" / "COMPLETED"), not an enum
- Auth cookies use `sameSite: 'lax'`, secure only in production

## API tokens

Personal tokens let Claude (or any script) read and add reading data without the password or `DATABASE_URL`. Create and revoke them at `/settings`; a token is shown once, and only its SHA-256 hash is stored (`ApiToken.tokenHash`). Format: `rt_` + 32 random bytes, base64url.

Send `Authorization: Bearer rt_...`. If an Authorization header is present and invalid or revoked, the request gets 401 with no fallback to the cookie. Tokens cannot list, create or revoke tokens.

| Endpoint | Notes |
|---|---|
| `GET /api/books?status=READING\|COMPLETED` | Your books |
| `GET /api/books/[id]` | One book with its sessions |
| `POST /api/books` | `title, author, genre, language, totalPages` (+ optional `subtitle, isbn, coverImage`). With a token, 409 `{ existingBookId }` if title and author match an existing book (case/space-insensitive) |
| `PUT /api/books/[id]`, `DELETE /api/books/[id]` | Token: only books with `source: "claude"`; delete also refused if the book has any web session (403) |
| `GET /api/sessions?from=YYYY-MM-DD&to=YYYY-MM-DD&bookId=...` | All optional, inclusive dates, newest first, includes `book.title` and `book.author` |
| `POST /api/sessions` | `bookId, endPage, date`. `date` is required with a token. Advances `currentPage` and can complete a book of either source. Returns `newBadges` and `seasonProgress` |
| `PATCH /api/sessions/[id]` (`{ date }`), `DELETE /api/sessions/[id]` | Token: only sessions with `source: "claude"` (403 otherwise) |

Validation errors return 400; other users' records 403.

## Deployment

Production URL: https://reading-tracker-eight-theta.vercel.app

Deployed on Vercel with Neon Postgres (database: `neon-blue-window`). Environment variables including `DATABASE_URL` are set automatically via the Vercel–Neon integration.

- `npx vercel --prod` — Deploy to production
- `npx vercel env pull .env.local` — Pull production env vars for local development
- `npx prisma db push` — Sync schema changes to the database
