import { ALL_GENRES, LANGUAGES } from '@/types';
import { parseAuthorsInput } from './authors';

/** Accepts a positive whole number, or a string of digits. Returns null otherwise. */
export function parsePositiveInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = parseInt(value, 10);
    return n > 0 && Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/** Accepts a real calendar date as YYYY-MM-DD and returns it at UTC midnight. */
export function parseDateString(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

export function isGenre(value: unknown): boolean {
  return typeof value === 'string' && (ALL_GENRES as string[]).includes(value);
}

export function isLanguage(value: unknown): boolean {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

/** Normalizes a title or author for duplicate detection. */
export function normalizeForMatch(value: string): string {
  return value.trim().toLowerCase();
}

/** Accepts a whole number (or a string of one, optionally negative). Returns null otherwise. */
export function parseInteger(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    const n = parseInt(value, 10);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/** True when a YYYY-MM-DD date is after today in every time zone (UTC today + 1 day). */
export function isFutureDate(date: Date): boolean {
  const latestToday = new Date();
  latestToday.setUTCHours(0, 0, 0, 0);
  latestToday.setUTCDate(latestToday.getUTCDate() + 1);
  return date.getTime() > latestToday.getTime();
}

export interface BookInput {
  title: string;
  subtitle: string | null;
  authors: string[];
  genre: string;
  language: string;
  totalPages: number;
  isbn: string | null;
}

/**
 * Optional book fields. `undefined` means "not in the request" (leave unchanged
 * on update), `null` means clear.
 */
export interface OptionalBookFields {
  publisher?: string | null;
  publishedYear?: number | null;
  originalYear?: number | null;
  rating?: number | null;
  startedAt?: Date | null;
}

const MAX_YEAR_AHEAD = 1;

export function parseOptionalBookFields(
  body: Record<string, unknown>,
): OptionalBookFields | { error: string } {
  const out: OptionalBookFields = {};
  const maxYear = new Date().getUTCFullYear() + MAX_YEAR_AHEAD;

  if ('publisher' in body) {
    const v = body.publisher;
    if (v === null || v === '') out.publisher = null;
    else if (typeof v === 'string' && v.trim().length <= 200) out.publisher = v.trim().replace(/\s+/g, ' ') || null;
    else return { error: 'publisher must be text (max 200 characters)' };
  }

  for (const [field, min] of [['publishedYear', 1000], ['originalYear', -3000]] as const) {
    if (!(field in body)) continue;
    const v = body[field];
    if (v === null || v === '') {
      out[field] = null;
      continue;
    }
    const year = parseInteger(v);
    if (year === null || year < min || year > maxYear) {
      return { error: `${field} must be a whole number between ${min} and ${maxYear}` };
    }
    out[field] = year;
  }

  if ('rating' in body) {
    const v = body.rating;
    if (v === null || v === '') out.rating = null;
    else {
      const rating = parseInteger(v);
      if (rating === null || rating < 1 || rating > 5) {
        return { error: 'rating must be a whole number from 1 to 5, or null' };
      }
      out.rating = rating;
    }
  }

  if ('startedAt' in body) {
    const v = body.startedAt;
    if (v === null || v === '') out.startedAt = null;
    else {
      const date = parseDateString(v);
      if (!date) return { error: 'startedAt must be a valid date in YYYY-MM-DD format' };
      if (isFutureDate(date)) return { error: 'startedAt cannot be in the future' };
      out.startedAt = date;
    }
  }

  return out;
}

/** Validates a create/update book body. Never reads `source` from the body. */
export function parseBookInput(body: Record<string, unknown>): BookInput | { error: string } {
  const { title, subtitle, genre, language, totalPages, isbn } = body;
  const authors = parseAuthorsInput(body);

  if (!title || !authors || !genre || !language || !totalPages) {
    return { error: 'Missing required fields: title, authors, genre, language, totalPages' };
  }
  if ('error' in authors) return authors;
  if (typeof title !== 'string' || !title.trim()) {
    return { error: 'title must be a non-empty string' };
  }
  if (!isGenre(genre)) {
    return { error: `Unknown genre "${String(genre)}". Must be one of: ${ALL_GENRES.join(', ')}` };
  }
  if (!isLanguage(language)) {
    return { error: `Unknown language "${String(language)}". Must be one of: ${LANGUAGES.join(', ')}` };
  }
  const totalPagesNum = parsePositiveInt(totalPages);
  if (totalPagesNum === null) {
    return { error: 'totalPages must be a positive whole number' };
  }

  return {
    title: title.trim(),
    subtitle: typeof subtitle === 'string' && subtitle.trim() ? subtitle.trim() : null,
    authors,
    genre: genre as string,
    language: language as string,
    totalPages: totalPagesNum,
    isbn: typeof isbn === 'string' && isbn.trim() ? isbn.trim() : null,
  };
}
