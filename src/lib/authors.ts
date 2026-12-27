import type { Prisma } from '@prisma/client';
import { prisma } from './db';

type Db = Prisma.TransactionClient | typeof prisma;

const MAX_AUTHORS = 20;
const MAX_NAME_LENGTH = 200;

/**
 * Matching key for an author name: lower case with spaces and punctuation
 * removed, so "C.S. Lewis" and "C. S. Lewis" are one author. Letters such as
 * ø and é are kept as they are.
 */
// Unicode spaces, punctuation and symbols. Built with RegExp because the
// tsconfig target predates the `u` flag in regex literals.
const NON_NAME_CHARS = new RegExp('[\\s\\p{P}\\p{S}]', 'gu');

export function authorNameKey(name: string): string {
  return name.normalize('NFC').toLowerCase().replace(NON_NAME_CHARS, '');
}

/** "A", "A and B", "A, B and C" — the legacy `author` string. */
export function joinAuthorNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Reads `authors: string[]` from a request body, falling back to a single
 * `author` string (never split). Trims, drops duplicates by name key.
 */
export function parseAuthorsInput(
  body: Record<string, unknown>,
): string[] | { error: string } | null {
  let raw: unknown[];
  if (body.authors !== undefined) {
    if (!Array.isArray(body.authors)) return { error: 'authors must be a list of names' };
    raw = body.authors;
  } else if (body.author !== undefined) {
    raw = [body.author];
  } else {
    return null;
  }

  const names: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== 'string') return { error: 'Each author must be a string' };
    const name = value.trim().replace(/\s+/g, ' ');
    const key = authorNameKey(name);
    if (!key) continue;
    if (name.length > MAX_NAME_LENGTH) {
      return { error: `Author names can be at most ${MAX_NAME_LENGTH} characters` };
    }
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }

  if (names.length === 0) return { error: 'At least one author is required' };
  if (names.length > MAX_AUTHORS) return { error: `At most ${MAX_AUTHORS} authors per book` };
  return names;
}

/** Find or create each author by name key; existing authors keep their name. */
export async function findOrCreateAuthors(db: Db, userId: string, names: string[]) {
  const authors = [];
  for (const name of names) {
    const nameKey = authorNameKey(name);
    authors.push(
      await db.author.upsert({
        where: { userId_nameKey: { userId, nameKey } },
        create: { userId, name, nameKey },
        update: {},
      }),
    );
  }
  return authors;
}

/** Replace a book's authors (in order) and keep the legacy `author` column in step. */
export async function setBookAuthors(db: Db, userId: string, bookId: string, names: string[]) {
  const before = await db.bookAuthor.findMany({ where: { bookId }, select: { authorId: true } });
  const authors = await findOrCreateAuthors(db, userId, names);

  await db.bookAuthor.deleteMany({ where: { bookId } });
  await db.bookAuthor.createMany({
    data: authors.map((a, position) => ({ bookId, authorId: a.id, position })),
  });
  await db.book.update({
    where: { id: bookId },
    data: { author: joinAuthorNames(authors.map((a) => a.name)) },
  });

  await deleteOrphanAuthors(db, before.map((b) => b.authorId));
}

/** Rewrite the legacy `author` column from the linked authors. */
export async function syncLegacyAuthorColumn(db: Db, bookIds: string[]) {
  for (const bookId of bookIds) {
    const links = await db.bookAuthor.findMany({
      where: { bookId },
      include: { author: true },
      orderBy: { position: 'asc' },
    });
    await db.book.update({
      where: { id: bookId },
      data: { author: joinAuthorNames(links.map((l) => l.author.name)) },
    });
  }
}

/** Remove authors left without books, so suggestions don't fill up with old typos. */
export async function deleteOrphanAuthors(db: Db, authorIds: string[]) {
  if (authorIds.length === 0) return;
  await db.author.deleteMany({ where: { id: { in: authorIds }, books: { none: {} } } });
}

/**
 * Rename an author. If the new name matches another of the user's authors, merge
 * this one into it. Returns the id of the author that remains.
 */
export async function renameAuthor(userId: string, authorId: string, newName: string) {
  const name = newName.trim().replace(/\s+/g, ' ');
  const nameKey = authorNameKey(name);

  return prisma.$transaction(async (tx) => {
    const target = await tx.author.findUnique({ where: { userId_nameKey: { userId, nameKey } } });

    if (!target || target.id === authorId) {
      await tx.author.update({ where: { id: authorId }, data: { name, nameKey } });
      const links = await tx.bookAuthor.findMany({ where: { authorId }, select: { bookId: true } });
      await syncLegacyAuthorColumn(tx, links.map((l) => l.bookId));
      return { id: authorId, merged: false };
    }

    // Merge: move each book link to the target, unless the book already has it.
    const links = await tx.bookAuthor.findMany({ where: { authorId } });
    for (const link of links) {
      const existing = await tx.bookAuthor.findUnique({
        where: { bookId_authorId: { bookId: link.bookId, authorId: target.id } },
      });
      await tx.bookAuthor.delete({
        where: { bookId_authorId: { bookId: link.bookId, authorId } },
      });
      if (!existing) {
        await tx.bookAuthor.create({
          data: { bookId: link.bookId, authorId: target.id, position: link.position },
        });
      }
    }
    await tx.author.delete({ where: { id: authorId } });
    await tx.author.update({ where: { id: target.id }, data: { name } });

    const affected = await tx.bookAuthor.findMany({
      where: { authorId: target.id },
      select: { bookId: true },
    });
    await syncLegacyAuthorColumn(tx, affected.map((l) => l.bookId));
    return { id: target.id, merged: true };
  });
}
