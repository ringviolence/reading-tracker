import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { authorNameKey, joinAuthorNames } from './authors';
import { bookInclude, serializeBook } from './books';
import type { RecordSource } from './auth';
import { parsePositiveInt } from './validation';
import {
  SERIES_STATE_ORDER,
  computeSeriesProgress,
  isMainNumber,
  type SlotStatus,
} from './seriesProgress';

type Db = Prisma.TransactionClient | typeof prisma;

const MAX_NAME_LENGTH = 200;
const MAX_NUMBER = 10000;

/** A rule about series numbers was broken; the route answers 400. */
export class SeriesError extends Error {}

/** Same matching key as authors: "The Expanse" = "the expanse". */
export const seriesNameKey = authorNameKey;

export function cleanSeriesName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  return seriesNameKey(name) && name.length <= MAX_NAME_LENGTH ? name : null;
}

export interface SeriesRef {
  name: string;
  number: number | null;
}

/**
 * Reads `series: { name, number? }` from a book body. `undefined` means not in
 * the request (leave unchanged), `null` means remove the book from its series.
 */
export function parseSeriesRef(
  body: Record<string, unknown>,
): SeriesRef | null | undefined | { error: string } {
  if (body.series === undefined) return undefined;
  if (body.series === null) return null;
  if (typeof body.series !== 'object' || Array.isArray(body.series)) {
    return { error: 'series must be { name, number } or null' };
  }
  const raw = body.series as Record<string, unknown>;
  const name = cleanSeriesName(raw.name);
  if (!name) return { error: `series.name is required (max ${MAX_NAME_LENGTH} characters)` };

  let number: number | null = null;
  if (raw.number !== undefined && raw.number !== null && raw.number !== '') {
    const n =
      typeof raw.number === 'number'
        ? raw.number
        : typeof raw.number === 'string' && /^-?\d+(\.\d+)?$/.test(raw.number.trim())
          ? parseFloat(raw.number)
          : NaN;
    if (!Number.isFinite(n) || n < 0 || n > MAX_NUMBER) {
      return { error: `series.number must be a number from 0 to ${MAX_NUMBER} (e.g. 6 or 2.5)` };
    }
    number = n;
  }
  return { name, number };
}

/**
 * The book's `seriesId`/`seriesNumber` for a parsed `series` value, finding or
 * creating the series by name. Throws SeriesError for a main number above the
 * series' totalBooks.
 */
export async function resolveBookSeries(
  db: Db,
  userId: string,
  source: RecordSource,
  ref: SeriesRef | null,
): Promise<{ seriesId: string | null; seriesNumber: number | null }> {
  if (ref === null) return { seriesId: null, seriesNumber: null };
  const nameKey = seriesNameKey(ref.name);
  const series = await db.series.upsert({
    where: { userId_nameKey: { userId, nameKey } },
    create: { userId, name: ref.name, nameKey, source },
    update: {},
  });
  if (series.totalBooks != null && isMainNumber(ref.number) && ref.number > series.totalBooks) {
    throw new SeriesError(
      `${series.name} has ${series.totalBooks} books; raise its totalBooks before adding book ${ref.number}`,
    );
  }
  return { seriesId: series.id, seriesNumber: ref.number };
}

/** Checks that readElsewhere and every main book number fit within totalBooks. */
function checkNumbersFit(totalBooks: number | null, readElsewhere: number[], bookNumbers: (number | null)[]) {
  if (totalBooks == null) return null;
  if (readElsewhere.some((n) => n > totalBooks)) {
    return `readElsewhere numbers must be from 1 to totalBooks (${totalBooks})`;
  }
  const above = bookNumbers.filter((n) => isMainNumber(n) && n > totalBooks);
  if (above.length > 0) {
    return `totalBooks (${totalBooks}) is below book ${Math.max(...(above as number[]))} in this series`;
  }
  return null;
}

export interface SeriesSettingsUpdate {
  totalBooks?: number | null;
  isComplete?: boolean;
  readElsewhere?: number[];
  following?: boolean;
}

/** Validates PATCH settings against the series' current values and its books. */
export function parseSeriesSettings(
  body: Record<string, unknown>,
  current: { totalBooks: number | null; readElsewhere: number[] },
  bookNumbers: (number | null)[],
): SeriesSettingsUpdate | { error: string } {
  const out: SeriesSettingsUpdate = {};

  if (body.totalBooks !== undefined) {
    if (body.totalBooks === null || body.totalBooks === '') out.totalBooks = null;
    else {
      const n = parsePositiveInt(body.totalBooks);
      if (n === null || n > MAX_NUMBER) {
        return { error: 'totalBooks must be a positive whole number, or null for an open-ended series' };
      }
      out.totalBooks = n;
    }
  }

  for (const field of ['isComplete', 'following'] as const) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'boolean') return { error: `${field} must be true or false` };
    out[field] = body[field] as boolean;
  }

  if (body.readElsewhere !== undefined) {
    if (!Array.isArray(body.readElsewhere)) return { error: 'readElsewhere must be a list of book numbers' };
    const numbers = new Set<number>();
    for (const v of body.readElsewhere) {
      const n = typeof v === 'number' && Number.isInteger(v) ? v : parsePositiveInt(v);
      if (n === null || n < 1 || n > MAX_NUMBER) {
        return { error: 'readElsewhere numbers must be whole numbers from 1 to totalBooks' };
      }
      numbers.add(n);
    }
    out.readElsewhere = Array.from(numbers).sort((a, b) => a - b);
  }

  const error = checkNumbersFit(
    out.totalBooks !== undefined ? out.totalBooks : current.totalBooks,
    out.readElsewhere ?? current.readElsewhere,
    bookNumbers,
  );
  return error ? { error } : out;
}

/** Include for series queries: its books (with cover, authors) and each book's latest session date. */
export const seriesInclude = {
  books: {
    include: {
      ...bookInclude,
      sessions: { select: { date: true }, orderBy: { date: 'desc' }, take: 1 },
    },
  },
} satisfies Prisma.SeriesInclude;

type SeriesWithBooks = Prisma.SeriesGetPayload<{ include: typeof seriesInclude }>;

/** API/page shape: stored fields plus the calculated state, counts, slots and books. */
export function serializeSeries(series: SeriesWithBooks) {
  const books = series.books
    .map(({ sessions, ...book }) => {
      const b = serializeBook(book);
      const last = [sessions[0]?.date, book.completedAt]
        .filter((d): d is Date => d != null)
        .sort((x, y) => y.getTime() - x.getTime())[0];
      return {
        id: b.id,
        title: b.title,
        subtitle: b.subtitle,
        author: b.author,
        authors: b.authors,
        status: b.status,
        seriesNumber: book.seriesNumber,
        coverUrl: b.coverUrl,
        rating: b.rating,
        completedAt: b.completedAt,
        lastReadAt: last ?? null,
      };
    })
    .sort((a, b) => (a.seriesNumber ?? Infinity) - (b.seriesNumber ?? Infinity));

  const progress = computeSeriesProgress(series, books);
  const authorNames: string[] = [];
  for (const book of books) {
    for (const a of book.authors) if (!authorNames.includes(a.name)) authorNames.push(a.name);
  }
  const lastReadAt =
    books
      .map((b) => b.lastReadAt)
      .filter((d): d is Date => d != null)
      .sort((x, y) => y.getTime() - x.getTime())[0] ?? null;

  return {
    id: series.id,
    name: series.name,
    totalBooks: series.totalBooks,
    isComplete: series.isComplete,
    readElsewhere: series.readElsewhere,
    following: series.following,
    source: series.source,
    createdAt: series.createdAt,
    author: joinAuthorNames(authorNames),
    state: progress.state,
    readCount: progress.readCount,
    nextNumber: progress.nextNumber,
    lastReadAt,
    slots: progress.slots.map((s) => ({
      number: s.number,
      status: s.status as SlotStatus,
      bookId: s.book?.id ?? null,
      readElsewhere: s.readElsewhere,
    })),
    books,
  };
}

export type SerializedSeries = ReturnType<typeof serializeSeries>;

/** Group order, then most recently read first (series never read in the tracker last). */
export function sortSeries(list: SerializedSeries[]): SerializedSeries[] {
  return [...list].sort((a, b) => {
    const group = SERIES_STATE_ORDER.indexOf(a.state) - SERIES_STATE_ORDER.indexOf(b.state);
    if (group !== 0) return group;
    const ta = a.lastReadAt?.getTime() ?? -Infinity;
    const tb = b.lastReadAt?.getTime() ?? -Infinity;
    if (ta !== tb) return tb - ta;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Rename a series. If the new name matches another of the user's series, merge
 * this one into it: its books move over, readElsewhere is combined, and the
 * target keeps its other settings. Returns the id of the series that remains.
 */
export async function renameSeries(userId: string, seriesId: string, newName: string) {
  const nameKey = seriesNameKey(newName);

  return prisma.$transaction(async (tx) => {
    const target = await tx.series.findUnique({ where: { userId_nameKey: { userId, nameKey } } });
    if (!target || target.id === seriesId) {
      await tx.series.update({ where: { id: seriesId }, data: { name: newName, nameKey } });
      return { id: seriesId, merged: false };
    }

    const source = await tx.series.findUniqueOrThrow({
      where: { id: seriesId },
      include: { books: { select: { seriesNumber: true } } },
    });
    const readElsewhere = Array.from(new Set([...target.readElsewhere, ...source.readElsewhere])).sort(
      (a, b) => a - b,
    );
    const error = checkNumbersFit(
      target.totalBooks,
      readElsewhere,
      source.books.map((b) => b.seriesNumber),
    );
    if (error) throw new SeriesError(`Can't merge into ${target.name}: ${error}`);

    await tx.book.updateMany({ where: { seriesId }, data: { seriesId: target.id } });
    await tx.series.delete({ where: { id: seriesId } });
    await tx.series.update({ where: { id: target.id }, data: { name: newName, readElsewhere } });
    return { id: target.id, merged: true };
  });
}

/** Delete a series; its books stay, without a series or number. */
export async function deleteSeries(seriesId: string) {
  await prisma.$transaction([
    prisma.book.updateMany({ where: { seriesId }, data: { seriesId: null, seriesNumber: null } }),
    prisma.series.delete({ where: { id: seriesId } }),
  ]);
}
