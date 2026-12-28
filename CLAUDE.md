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

**Frontend pages** (`src/app/`): Next.js App Router with server components for data-fetching pages and `'use client'` components for interactive forms. Pages: dashboard (`/`), auth (`/login`, `/register`), books (`/books`, with a Series tab at `/books?view=series`; `/books/new`, which takes `?series=…&number=…`; `/books/[id]`), series (`/series/[id]`, with slots, read-elsewhere marks, edit, rename/merge and delete), authors (`/authors/[id]`, with rename/merge), reading log (`/log`), badges (`/badges`), season history (`/seasons`), settings with API token management (`/settings`).

**API routes** (`src/app/api/`): Handle auth (`login`, `register`, `logout`), books (CRUD), reading sessions (logging, editing, badge awarding), API tokens, and a nightly cron (`cron/season-init`, see `vercel.json`). Books and sessions routes authenticate with `getActor(request)` from `src/lib/auth.ts`, which accepts the session cookie or an API token (see below). Token management uses `getCookieUser(request)` (cookie only).

**Business logic** (`src/lib/`):
- `auth.ts` — bcrypt password hashing, session creation/validation via HTTP-only cookies (30-day expiry), API token generation/hashing, `getActor()`
- `badges.ts` — 28 badges in 7 lines × 4 tiers (bronze/silver/gold/diamond), measured per season. `refreshSeasonProgress()` awards badges and recomputes a season's XP/level; `recalculateSeasons()` does the same with `revoke: true` (removes badges no longer earned) for every season touched by a list of dates; `summarizeSeason()` computes historical recaps on the fly
- `levels.ts` — Level curve (cumulative XP for level n = 4n² + 4n)
- `seasons.ts` — Meteorological seasons (spring Mar–May … winter Dec–Feb), keyed by UTC date
- `streaks.ts` — Reading streak calculation (consecutive days), relative to the reader's local "today"
- `dates.ts` — `todayKey(timeZone)` (server, from the `tz` cookie) and `localTodayKey()` (browser)
- `validation.ts` — Input checks shared by the books and sessions routes (genre/language lists, positive integers, `YYYY-MM-DD` dates, optional book fields)
- `authors.ts` — `authorNameKey()` (lower case, spaces/punctuation removed, letters like ø/é kept), find-or-create, `setBookAuthors()`, `renameAuthor()` (merges on a matching key), orphan cleanup
- `books.ts` — `bookInclude` (ordered authors + cover hash, never image data) and `serializeBook()` (adds `authors`, joined `author`, `coverUrl`); `loggedCompletedBookWhere` excludes past books
- `bookDisplay.ts` — Client-safe `coverUrl()` and `formatYears()` ("2015 (first published 2008)")
- `covers.ts` — `sharp` pipeline: one WebP per book, ≤ 600 × 900, rotation applied, metadata stripped; save from upload, link, or Open Library by ISBN
- `safeFetch.ts` — Downloads for cover links: https only, private/local addresses refused before every hop (≤ 3 redirects), connection pinned to the checked IP, 10 s / 10 MB limits
- `shrinkImage.ts` — Browser-side: shrinks photos over 3 MB before upload (Vercel's request limit is 4.5 MB)
- `series.ts` — Series find-or-create by name key for books (`resolveBookSeries`), settings validation, `serializeSeries()` (stored fields + calculated progress), `sortSeries()`, `renameSeries()` (merges on a matching key), `deleteSeries()`
- `seriesProgress.ts` — Client-safe progress rules: `computeSeriesProgress()` (slots, read count, next up, state), `seriesLabel()` ("The Expanse #6")
- `points.ts` — Legacy points calculation, no longer used
- `db.ts` — Singleton Prisma client

**Database** (`prisma/schema.prisma`): PostgreSQL (Neon in production) with models for User, Session (auth cookie), ApiToken, Book, Author + BookAuthor (ordered authors per book), BookCover (image bytes, separate so book lists never load them), Series (one per book at most, via `Book.seriesId` + `Book.seriesNumber`), ReadingSession, Season, SeasonProgress (XP/level per user per season), and BadgeAward (per user per season). Requires `DATABASE_URL` environment variable (set automatically via Vercel). Path alias `@/*` maps to `./src/*`.

**Types** (`src/types/index.ts`): Shared types including `BookStatus`, `Genre` (24 genres in fiction/non-fiction/other groups), `LANGUAGES`, and genre arrays/labels (`ALL_GENRES`, `GENRE_LABELS`).

## Key Conventions

- Genre and language must be values from `ALL_GENRES` / `LANGUAGES`; the API rejects anything else, because distinct genres and languages count towards badges
- Session dates are stored as UTC midnight of the day they were read for (`YYYY-MM-DD` → `T00:00:00.000Z`). The log form sends the browser's local date
- Badge awarding happens in `POST /api/sessions` after logging. Deleting or re-dating a session, and deleting or editing a book, call `recalculateSeasons()` so badges, XP and level reflect the remaining data. The nightly cron only awards, never revokes
- **Past books**: a `COMPLETED` book with no sessions (added as "already read"). It counts in "books completed" and appears on `/seasons` in the season it was finished, but gives no XP or badges — use `loggedCompletedBookWhere` / filter on session count wherever completed books feed metrics
- **Authors**: books link to `Author` rows via `BookAuthor` (ordered by `position`). The legacy `Book.author` string column is still written (joined "A, B and C") until it is dropped; read authors from the relation
- **Covers**: always shown from `/api/books/[id]/cover?v=<hash>` (`coverUrl`). Pages never load images from other sites. The legacy `Book.coverImage` column is no longer read except by the migration script
- **Series**: a book is in at most one series, with an optional `seriesNumber` (decimals allowed). Nothing about progress is stored; it is worked out from the books by `computeSeriesProgress()`:
  - Main books have a whole number from 1 up. A number is *read* if a completed book has it or it is in `readElsewhere`, *reading* if a book with it is in progress, otherwise *unread*. Each number counts once. 0, fractions (2.5) and books without a number are extras: shown, never counted
  - Slots run 1..`totalBooks`; for an open-ended series (`totalBooks` empty) only the known numbers are shown
  - *Next up*: the first unread number after the highest read/reading one, else the lowest unread; never above `totalBooks`. None when `following` is false or the series is open-ended
  - State, first that fits: Open-ended (no `totalBooks`) → Finished (all read, `isComplete`) → Caught up (all read) → Not continuing (some unread, not `following`) → In progress
  - A main number (in a book or `readElsewhere`) above `totalBooks` is refused with 400, so raise the total first. Deleting a series keeps its books and clears both fields; series are never deleted automatically
- Every `Book`, `ReadingSession` and `Series` has `source`: `"web"` (cookie) or `"claude"` (API token), set by the server from how the request authenticated, never from the body
- Books use string status values ("READING" / "COMPLETED"), not an enum
- Auth cookies use `sameSite: 'lax'`, secure only in production

## API tokens

Personal tokens let Claude (or any script) read and add reading data without the password or `DATABASE_URL`. Create and revoke them at `/settings`; a token is shown once, and only its SHA-256 hash is stored (`ApiToken.tokenHash`). Format: `rt_` + 32 random bytes, base64url.

Send `Authorization: Bearer rt_...`. If an Authorization header is present and invalid or revoked, the request gets 401 with no fallback to the cookie. Tokens cannot list, create or revoke tokens.

| Endpoint | Notes |
|---|---|
| `GET /api/books?status=READING\|COMPLETED` | Your books. Each has `authors: [{ id, name }]`, `author` (joined string), `coverUrl`, `series: { id, name, number }` or `null` |
| `GET /api/books/[id]` | One book with its sessions |
| `POST /api/books` | `title, authors: string[], genre, language, totalPages` (a single `author` string is still accepted). Optional: `subtitle, isbn, publisher, publishedYear, originalYear, rating (1–5), coverImage` (a link, downloaded once), `series: { name, number? }` (found or created by name key; `null` = no series). Finished book: `status: "COMPLETED"` + `completedAt` (required) + optional `startedAt` — no sessions, no XP. With a token, 409 `{ existingBookId }` on the same title (case/space-insensitive) with at least one author in common. A failed cover link is reported as `coverError`; the book is still saved |
| `PUT /api/books/[id]` | Same fields as POST, including `series`. Optional fields missing from the request stay unchanged; `null` clears them. `startedAt` and `completedAt` only on books without sessions |
| `PATCH /api/books/[id]` | Only the optional fields (e.g. `{ "rating": 4 }` or `{ "series": { "name": "The Expanse", "number": 6 } }`). For `series`, missing = unchanged, `null` = remove from its series |
| `GET /api/series`, `GET /api/series/[id]` | Stored fields (`totalBooks, isComplete, readElsewhere, following, source`) plus calculated `state` (`IN_PROGRESS`, `CAUGHT_UP`, `FINISHED`, `OPEN_ENDED`, `NOT_CONTINUING`), `readCount`, `nextNumber`, `author`, `slots` (`{ number, status, bookId, readElsewhere }`) and `books`. The list is grouped by state, most recently read first |
| `PATCH /api/series/[id]` | `totalBooks` (positive whole number or `null`), `isComplete`, `readElsewhere` (whole numbers 1..`totalBooks`, replaces the list), `following`. Token: only series with `source: "claude"`. `name` renames (cookie only) and merges into a series with the same key: the target keeps its settings, `readElsewhere` is combined, books move over; the response's `id` is the one that remains |
| `DELETE /api/series/[id]` | Cookie only. Books stay, without a series |
| `DELETE /api/books/[id]` | Token: only books with `source: "claude"`, and refused if the book has any web session (403). PUT/PATCH/cover changes follow the same `source` rule |
| `GET /api/books/[id]/cover` | The stored WebP (owner only, cached immutably) |
| `PUT /api/books/[id]/cover` | Multipart `file`, a raw image body, or `{ "url": "https://..." }`; `DELETE` removes it |
| `GET /api/authors`, `GET /api/authors/[id]` | Your authors (with `bookCount`); one author with their books. Renaming (`PATCH`, `{ name }`) is cookie-only and merges into an author with the same name key |
| `GET /api/publishers` | Publishers used before, for suggestions |
| `GET /api/sessions?from=YYYY-MM-DD&to=YYYY-MM-DD&bookId=...` | All optional, inclusive dates, newest first, includes `book.title` and `book.author` |
| `POST /api/sessions` | `bookId, endPage, date`. `date` is required with a token. Advances `currentPage` and can complete a book of either source. Returns `newBadges` and `seasonProgress` |
| `PATCH /api/sessions/[id]` (`{ date }`), `DELETE /api/sessions/[id]` | Token: only sessions with `source: "claude"` (403 otherwise) |

Validation errors return 400; other users' records 403.

## One-time data migrations

Both print a plan by default and only write with `--apply`. Run against production with `DATABASE_URL` set to the Neon direct (non-pooler) URL:

- `npx tsx scripts/migrate-authors.ts` — turns each legacy `author` string into Author records, splitting on commas and " and "
- `npx tsx scripts/migrate-covers.ts` — downloads each `coverImage` link or Open Library ISBN cover (1.5 s apart) into BookCover and lists failures

After checking the result in production, drop `Book.author` and `Book.coverImage` (remove them from the schema and from `setBookAuthors`/`syncLegacyAuthorColumn`, the book create in `POST /api/books`, and the seed).

## Deployment

Production URL: https://reading-tracker-eight-theta.vercel.app

Deployed on Vercel with Neon Postgres (database: `neon-blue-window`). Environment variables including `DATABASE_URL` are set automatically via the Vercel–Neon integration.

- `npx vercel --prod` — Deploy to production
- `npx vercel env pull .env.local` — Pull production env vars for local development
- `npx prisma db push` — Sync schema changes to the database
