import { ALL_GENRES, LANGUAGES } from '@/types';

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

export interface BookInput {
  title: string;
  subtitle: string | null;
  author: string;
  genre: string;
  language: string;
  totalPages: number;
  isbn: string | null;
  coverImage: string | null;
}

/** Validates a create/update book body. Never reads `source` from the body. */
export function parseBookInput(body: Record<string, unknown>): BookInput | { error: string } {
  const { title, subtitle, author, genre, language, totalPages, isbn, coverImage } = body;

  if (!title || !author || !genre || !language || !totalPages) {
    return { error: 'Missing required fields: title, author, genre, language, totalPages' };
  }
  if (typeof title !== 'string' || !title.trim() || typeof author !== 'string' || !author.trim()) {
    return { error: 'title and author must be non-empty strings' };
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
    author: author.trim(),
    genre: genre as string,
    language: language as string,
    totalPages: totalPagesNum,
    isbn: typeof isbn === 'string' && isbn.trim() ? isbn.trim() : null,
    coverImage: typeof coverImage === 'string' && coverImage.trim() ? coverImage.trim() : null,
  };
}
