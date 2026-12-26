import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor, type Actor } from '@/lib/auth';
import { recalculateSeasons } from '@/lib/badges';
import { parseDateString } from '@/lib/validation';

async function loadOwnedSession(actor: Actor, id: string) {
  const session = await prisma.readingSession.findUnique({ where: { id } });
  if (!session) {
    return { error: NextResponse.json({ error: 'Session not found' }, { status: 404 }) };
  }
  if (session.userId !== actor.user.id) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 403 }) };
  }
  if (actor.source === 'claude' && session.source !== 'claude') {
    return {
      error: NextResponse.json(
        { error: 'API tokens can only change sessions added with a token' },
        { status: 403 },
      ),
    };
  }
  return { session };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const actor = await getActor(request);
  if (!actor) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const loaded = await loadOwnedSession(actor, id);
  if (loaded.error) return loaded.error;
  const { session } = loaded;

  try {
    const body = await request.json();
    const { date } = body;

    if (!date) {
      return NextResponse.json({ error: 'Date is required' }, { status: 400 });
    }
    const newDate = parseDateString(date);
    if (!newDate) {
      return NextResponse.json(
        { error: 'date must be a valid date in YYYY-MM-DD format' },
        { status: 400 },
      );
    }

    const book = await prisma.book.findUnique({ where: { id: session.bookId } });
    // The session that finished the book carries its completion date with it.
    const isCompletingSession =
      book?.status === 'COMPLETED' && session.endPage >= book.totalPages;

    const updated = await prisma.$transaction(async (tx) => {
      if (isCompletingSession) {
        await tx.book.update({ where: { id: session.bookId }, data: { completedAt: newDate } });
      }
      return tx.readingSession.update({ where: { id }, data: { date: newDate } });
    });

    await recalculateSeasons(actor.user.id, [session.date, newDate]);

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating session:', error);
    return NextResponse.json({ error: 'Failed to update session' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const actor = await getActor(request);
  if (!actor) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const loaded = await loadOwnedSession(actor, id);
  if (loaded.error) return loaded.error;
  const { session } = loaded;

  const book = await prisma.book.findUnique({ where: { id: session.bookId } });

  await prisma.$transaction(async (tx) => {
    // Check if this is the most recent session for the book
    const latestSession = await tx.readingSession.findFirst({
      where: { bookId: session.bookId },
      orderBy: { endPage: 'desc' },
    });
    const isLatest = latestSession?.id === session.id;

    await tx.readingSession.delete({ where: { id } });

    if (isLatest) {
      // Find the new latest session for this book
      const previousSession = await tx.readingSession.findFirst({
        where: { bookId: session.bookId },
        orderBy: { endPage: 'desc' },
      });

      await tx.book.update({
        where: { id: session.bookId },
        data: {
          currentPage: previousSession ? previousSession.endPage : 0,
          // If the book was completed and we're rewinding, set back to READING
          ...(book?.status === 'COMPLETED'
            ? { status: 'READING', completedAt: null }
            : {}),
        },
      });
    }
  });

  // The book's completion may have counted in a different season than the session.
  await recalculateSeasons(actor.user.id, [session.date, book?.completedAt]);

  return NextResponse.json({ success: true });
}
