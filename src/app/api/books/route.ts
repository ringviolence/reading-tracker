import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';
import { authorNameKey, joinAuthorNames, setBookAuthors } from '@/lib/authors';
import { bookInclude, serializeBook } from '@/lib/books';
import { tryAttachCover } from '@/lib/covers';
import { parseSeriesRef, resolveBookSeries, SeriesError } from '@/lib/series';
import {
  isFutureDate,
  normalizeForMatch,
  parseBookInput,
  parseDateString,
  parseOptionalBookFields,
} from '@/lib/validation';

// Saving a cover link can take up to 10 seconds.
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');

  const books = await prisma.book.findMany({
    where: { userId: actor.user.id, ...(status ? { status } : {}) },
    include: bookInclude,
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json(books.map(serializeBook));
}

export async function POST(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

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
    const seriesRef = parseSeriesRef(body);
    if (seriesRef && 'error' in seriesRef) {
      return NextResponse.json({ error: seriesRef.error }, { status: 400 });
    }

    // A book that is already finished: no sessions, so no XP or badges.
    const status = body.status ?? 'READING';
    if (status !== 'READING' && status !== 'COMPLETED') {
      return NextResponse.json({ error: 'status must be READING or COMPLETED' }, { status: 400 });
    }
    let completedAt: Date | null = null;
    if (status === 'COMPLETED') {
      completedAt = parseDateString(body.completedAt);
      if (!completedAt) {
        return NextResponse.json(
          { error: 'completedAt (YYYY-MM-DD) is required for a finished book' },
          { status: 400 },
        );
      }
      if (isFutureDate(completedAt)) {
        return NextResponse.json({ error: 'completedAt cannot be in the future' }, { status: 400 });
      }
      if (optional.startedAt && optional.startedAt > completedAt) {
        return NextResponse.json(
          { error: 'startedAt cannot be after completedAt' },
          { status: 400 },
        );
      }
    } else if (body.completedAt !== undefined && body.completedAt !== null) {
      return NextResponse.json(
        { error: 'completedAt is only allowed with status COMPLETED' },
        { status: 400 },
      );
    }

    if (actor.source === 'claude') {
      // Same title and at least one author in common.
      const title = normalizeForMatch(input.title);
      const keys = new Set(input.authors.map(authorNameKey));
      const candidates = await prisma.book.findMany({
        where: { userId: actor.user.id },
        select: { id: true, title: true, authors: { select: { author: { select: { nameKey: true } } } } },
      });
      const existing = candidates.find(
        (b) =>
          normalizeForMatch(b.title) === title &&
          b.authors.some((a) => keys.has(a.author.nameKey)),
      );
      if (existing) {
        return NextResponse.json(
          {
            error: 'A book with this title and an author in common already exists',
            existingBookId: existing.id,
          },
          { status: 409 },
        );
      }
    }

    const { authors, ...bookFields } = input;
    const created = await prisma.$transaction(async (tx) => {
      const series = seriesRef
        ? await resolveBookSeries(tx, actor.user.id, actor.source, seriesRef)
        : {};
      const book = await tx.book.create({
        data: {
          userId: actor.user.id,
          ...bookFields,
          ...optional,
          ...series,
          author: joinAuthorNames(authors),
          source: actor.source,
          status,
          completedAt,
          currentPage: status === 'COMPLETED' ? input.totalPages : 0,
        },
      });
      await setBookAuthors(tx, actor.user.id, book.id, authors);
      return book;
    });

    const coverError = await tryAttachCover(created.id, {
      url: typeof body.coverImage === 'string' ? body.coverImage.trim() : null,
      isbn: input.isbn,
    });

    const book = await prisma.book.findUniqueOrThrow({
      where: { id: created.id },
      include: bookInclude,
    });
    return NextResponse.json(
      { ...serializeBook(book), ...(coverError ? { coverError } : {}) },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SeriesError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Error creating book:', error);
    return NextResponse.json({ error: 'Failed to create book' }, { status: 500 });
  }
}
