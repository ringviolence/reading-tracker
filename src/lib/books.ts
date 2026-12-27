import type { Prisma } from '@prisma/client';
import { joinAuthorNames } from './authors';
import { coverUrl, type AuthorRef } from './bookDisplay';

/** Include for book queries: ordered authors and the cover hash (never the image data). */
export const bookInclude = {
  authors: {
    include: { author: { select: { id: true, name: true } } },
    orderBy: { position: 'asc' },
  },
  cover: { select: { hash: true } },
} satisfies Prisma.BookInclude;

type BookWithRelations = Prisma.BookGetPayload<{ include: typeof bookInclude }>;

export type SerializedBook<T extends BookWithRelations> = Omit<
  T,
  'authors' | 'cover' | 'coverImage'
> & {
  authors: AuthorRef[];
  author: string;
  coverUrl: string | null;
};

/**
 * API/page shape of a book: `authors` as `{ id, name }` in order, `author` as the
 * joined string (kept for existing API clients), and a same-origin `coverUrl`.
 */
export function serializeBook<T extends BookWithRelations>(book: T): SerializedBook<T> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { authors, cover, coverImage, ...rest } = book;
  const refs = authors.map((a) => ({ id: a.author.id, name: a.author.name }));
  return {
    ...rest,
    authors: refs,
    author: joinAuthorNames(refs.map((a) => a.name)),
    coverUrl: coverUrl(book.id, cover),
  };
}

/** Past books are finished books with no sessions: shown, but no XP or badges. */
export const loggedCompletedBookWhere = {
  status: 'COMPLETED',
  sessions: { some: {} },
} satisfies Prisma.BookWhereInput;
