import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';
import { ensureSeason, refreshSeasonProgress } from '@/lib/badges';
import { parseDateString, parsePositiveInt } from '@/lib/validation';
import { joinAuthorNames } from '@/lib/authors';

class SessionConflictError extends Error {}

export async function GET(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const fromParam = searchParams.get('from');
  const toParam = searchParams.get('to');
  const bookId = searchParams.get('bookId');

  const from = fromParam === null ? null : parseDateString(fromParam);
  const to = toParam === null ? null : parseDateString(toParam);
  if ((fromParam !== null && !from) || (toParam !== null && !to)) {
    return NextResponse.json(
      { error: 'from and to must be valid dates in YYYY-MM-DD format' },
      { status: 400 },
    );
  }

  // `to` is inclusive. Compare against the start of the next day, since older
  // sessions may be stored at a time of day rather than at UTC midnight.
  const beforeDay = to ? new Date(to.getTime() + 24 * 60 * 60 * 1000) : null;

  const sessions = await prisma.readingSession.findMany({
    where: {
      userId: actor.user.id,
      ...(bookId ? { bookId } : {}),
      ...(from || beforeDay
        ? { date: { ...(from ? { gte: from } : {}), ...(beforeDay ? { lt: beforeDay } : {}) } }
        : {}),
    },
    include: {
      book: {
        select: {
          title: true,
          authors: {
            select: { author: { select: { id: true, name: true } } },
            orderBy: { position: 'asc' },
          },
        },
      },
    },
    orderBy: [{ date: 'desc' }, { endPage: 'desc' }],
  });

  return NextResponse.json(
    sessions.map((s) => {
      const authors = s.book.authors.map((a) => a.author);
      return {
        ...s,
        book: {
          title: s.book.title,
          authors,
          author: joinAuthorNames(authors.map((a) => a.name)),
        },
      };
    }),
  );
}

export async function POST(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { user } = actor;

  try {
    const body = await request.json();
    const { bookId, endPage, date } = body;

    if (!bookId || endPage === undefined) {
      return NextResponse.json(
        { error: 'Missing required fields: bookId, endPage' },
        { status: 400 },
      );
    }

    const endPageNum = parsePositiveInt(endPage);
    if (endPageNum === null) {
      return NextResponse.json(
        { error: 'endPage must be a positive whole number' },
        { status: 400 },
      );
    }

    if (actor.source === 'claude' && date === undefined) {
      return NextResponse.json(
        { error: 'date (YYYY-MM-DD) is required when using an API token' },
        { status: 400 },
      );
    }
    const sessionDate =
      date === undefined || date === null || date === ''
        ? parseDateString(new Date().toISOString().split('T')[0])!
        : parseDateString(date);
    if (!sessionDate) {
      return NextResponse.json(
        { error: 'date must be a valid date in YYYY-MM-DD format' },
        { status: 400 },
      );
    }

    const book = await prisma.book.findUnique({ where: { id: bookId } });
    if (!book) return NextResponse.json({ error: 'Book not found' }, { status: 404 });
    if (book.userId !== user.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });

    if (endPageNum <= book.currentPage) {
      return NextResponse.json(
        { error: 'End page must be greater than current page' },
        { status: 400 },
      );
    }
    if (endPageNum > book.totalPages) {
      return NextResponse.json(
        { error: 'End page cannot exceed total pages' },
        { status: 400 },
      );
    }

    const pagesRead = endPageNum - book.currentPage;
    const bookCompleted = endPageNum >= book.totalPages;

    const session = await prisma.$transaction(async (tx) => {
      // Only advance from the page we validated against, so two concurrent
      // logs can't both start from the same page.
      const { count } = await tx.book.updateMany({
        where: { id: bookId, currentPage: book.currentPage },
        data: {
          currentPage: endPageNum,
          ...(bookCompleted ? { status: 'COMPLETED', completedAt: sessionDate } : {}),
        },
      });
      if (count === 0) throw new SessionConflictError();

      return tx.readingSession.create({
        data: {
          userId: user.id,
          bookId,
          date: sessionDate,
          startPage: book.currentPage,
          endPage: endPageNum,
          pagesRead,
          source: actor.source,
        },
      });
    });

    const season = await ensureSeason(sessionDate);
    const { newBadges, xp, level } = await refreshSeasonProgress(user.id, season);

    return NextResponse.json({
      session,
      pagesRead,
      bookCompleted,
      newBadges,
      seasonProgress: { xp, level },
    });
  } catch (error) {
    if (error instanceof SessionConflictError) {
      return NextResponse.json(
        { error: 'The book was updated by another request. Reload and try again.' },
        { status: 409 },
      );
    }
    console.error('Error creating session:', error);
    return NextResponse.json({ error: 'Failed to log reading session' }, { status: 500 });
  }
}
