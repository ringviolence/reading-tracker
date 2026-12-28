import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor, type Actor } from '@/lib/auth';
import { deleteOrphanAuthors, setBookAuthors } from '@/lib/authors';
import { recalculateSeasons } from '@/lib/badges';
import { bookInclude, serializeBook } from '@/lib/books';
import { tryAttachCover } from '@/lib/covers';
import { parseSeriesRef, resolveBookSeries, SeriesError } from '@/lib/series';
import {
  isFutureDate,
  parseBookInput,
  parseDateString,
  parseOptionalBookFields,
  type OptionalBookFields,
} from '@/lib/validation';

// Saving a cover link can take up to 10 seconds.
export const maxDuration = 30;

async function loadOwnedBook(actor: Actor, id: string, { forWrite }: { forWrite: boolean }) {
  const book = await prisma.book.findUnique({
    where: { id },
    include: { _count: { select: { sessions: true } } },
  });
  if (!book) return { error: NextResponse.json({ error: 'Book not found' }, { status: 404 }) };
  if (book.userId !== actor.user.id) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 403 }) };
  }
  if (forWrite && actor.source === 'claude' && book.source !== 'claude') {
    return {
      error: NextResponse.json(
        { error: 'API tokens can only change books added with a token' },
        { status: 403 },
      ),
    };
  }
  return { book };
}

type LoadedBook = NonNullable<Awaited<ReturnType<typeof loadOwnedBook>>['book']>;

/**
 * Checks shared by PUT and PATCH: startedAt only for books without sessions,
 * and completedAt (editable only on past books) not before startedAt.
 */
function checkDates(
  book: LoadedBook,
  optional: OptionalBookFields,
  body: Record<string, unknown>,
): { completedAt?: Date } | { error: string } {
  const isPastBook = book.status === 'COMPLETED' && book._count.sessions === 0;

  if (optional.startedAt && book._count.sessions > 0) {
    return { error: 'startedAt can only be set on books without sessions; the first session is the start' };
  }

  let completedAt: Date | undefined;
  if (body.completedAt !== undefined) {
    if (!isPastBook) {
      return { error: 'completedAt can only be changed on a finished book without sessions' };
    }
    const parsed = parseDateString(body.completedAt);
    if (!parsed) return { error: 'completedAt must be a valid date in YYYY-MM-DD format' };
    if (isFutureDate(parsed)) return { error: 'completedAt cannot be in the future' };
    completedAt = parsed;
  }

  const start = optional.startedAt === undefined ? book.startedAt : optional.startedAt;
  const end = completedAt ?? book.completedAt;
  if (start && end && start > end) return { error: 'startedAt cannot be after completedAt' };

  return completedAt ? { completedAt } : {};
}

async function respondWithBook(id: string, extra: Record<string, unknown> = {}) {
  const book = await prisma.book.findUniqueOrThrow({ where: { id }, include: bookInclude });
  return NextResponse.json({ ...serializeBook(book), ...extra });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const book = await prisma.book.findUnique({
    where: { id },
    include: { ...bookInclude, sessions: { orderBy: { date: 'desc' } } },
  });

  if (!book) return NextResponse.json({ error: 'Book not found' }, { status: 404 });
  if (book.userId !== actor.user.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });

  return NextResponse.json(serializeBook(book));
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const loaded = await loadOwnedBook(actor, id, { forWrite: true });
  if (loaded.error) return loaded.error;
  const { book } = loaded;

  try {
    const body = await request.json();
    const input = parseBookInput(body);
    if ('error' in input) {
      return NextResponse.json({ error: input.error }, { status: 400 });
    }
    const optional = parseOptionalBookFields(body);
    if ('error' in optional) {
      return NextResponse.json({ error: optional.error }, { status: 400 });
    }
    const dates = checkDates(book, optional, body);
    if ('error' in dates) {
      return NextResponse.json({ error: dates.error }, { status: 400 });
    }
    const seriesRef = parseSeriesRef(body);
    if (seriesRef && 'error' in seriesRef) {
      return NextResponse.json({ error: seriesRef.error }, { status: 400 });
    }

    // A finished book without sessions keeps its page count in step.
    const isPastBook = book.status === 'COMPLETED' && book._count.sessions === 0;
    if (!isPastBook && input.totalPages < book.currentPage) {
      return NextResponse.json(
        { error: 'Total pages cannot be less than current reading progress' },
        { status: 400 },
      );
    }

    const { authors, ...bookFields } = input;
    await prisma.$transaction(async (tx) => {
      const series =
        seriesRef !== undefined
          ? await resolveBookSeries(tx, actor.user.id, actor.source, seriesRef)
          : {};
      await tx.book.update({
        where: { id },
        data: {
          ...bookFields,
          ...optional,
          ...dates,
          ...series,
          ...(isPastBook ? { currentPage: input.totalPages } : {}),
        },
      });
      await setBookAuthors(tx, actor.user.id, id, authors);
    });

    // Genre, language and page count feed the completed-book badges. Past
    // books give no badges, so their season is left alone.
    if (!isPastBook) await recalculateSeasons(actor.user.id, [book.completedAt]);

    const newCoverUrl =
      typeof body.coverImage === 'string' && body.coverImage.trim() ? body.coverImage.trim() : null;
    const coverError = await tryAttachCover(id, {
      url: newCoverUrl,
      // Look up Open Library only when the ISBN is new or changed.
      isbn: input.isbn !== book.isbn ? input.isbn : null,
    });

    return respondWithBook(id, coverError ? { coverError } : {});
  } catch (error) {
    if (error instanceof SeriesError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Error updating book:', error);
    return NextResponse.json({ error: 'Failed to update book' }, { status: 500 });
  }
}

/** Partial update of the optional fields (rating, years, publisher, dates, series). */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const loaded = await loadOwnedBook(actor, id, { forWrite: true });
  if (loaded.error) return loaded.error;
  const { book } = loaded;

  try {
    const body = await request.json();
    const optional = parseOptionalBookFields(body);
    if ('error' in optional) {
      return NextResponse.json({ error: optional.error }, { status: 400 });
    }
    const dates = checkDates(book, optional, body);
    if ('error' in dates) {
      return NextResponse.json({ error: dates.error }, { status: 400 });
    }
    const seriesRef = parseSeriesRef(body);
    if (seriesRef && 'error' in seriesRef) {
      return NextResponse.json({ error: seriesRef.error }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      const series =
        seriesRef !== undefined
          ? await resolveBookSeries(tx, actor.user.id, actor.source, seriesRef)
          : {};
      await tx.book.update({ where: { id }, data: { ...optional, ...dates, ...series } });
    });
    return respondWithBook(id);
  } catch (error) {
    if (error instanceof SeriesError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Error updating book:', error);
    return NextResponse.json({ error: 'Failed to update book' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const book = await prisma.book.findUnique({
    where: { id },
    include: {
      sessions: { select: { date: true, source: true } },
      authors: { select: { authorId: true } },
    },
  });
  if (!book) return NextResponse.json({ error: 'Book not found' }, { status: 404 });
  if (book.userId !== actor.user.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  if (actor.source === 'claude') {
    if (book.source !== 'claude') {
      return NextResponse.json(
        { error: 'API tokens can only delete books added with a token' },
        { status: 403 },
      );
    }
    if (book.sessions.some((s) => s.source !== 'claude')) {
      return NextResponse.json(
        { error: 'API tokens cannot delete a book with sessions logged on the web' },
        { status: 403 },
      );
    }
  }

  await prisma.book.delete({ where: { id } });
  await deleteOrphanAuthors(prisma, book.authors.map((a) => a.authorId));

  // A past book (no sessions) never counted towards a season.
  if (book.sessions.length > 0) {
    await recalculateSeasons(actor.user.id, [
      ...book.sessions.map((s) => s.date),
      book.completedAt,
    ]);
  }

  return NextResponse.json({ success: true });
}
