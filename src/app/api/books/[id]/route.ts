import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';
import { recalculateSeasons } from '@/lib/badges';
import { parseBookInput } from '@/lib/validation';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const book = await prisma.book.findUnique({
    where: { id },
    include: { sessions: { orderBy: { date: 'desc' } } },
  });

  if (!book) return NextResponse.json({ error: 'Book not found' }, { status: 404 });
  if (book.userId !== actor.user.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });

  return NextResponse.json(book);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const book = await prisma.book.findUnique({ where: { id } });
  if (!book) return NextResponse.json({ error: 'Book not found' }, { status: 404 });
  if (book.userId !== actor.user.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  if (actor.source === 'claude' && book.source !== 'claude') {
    return NextResponse.json(
      { error: 'API tokens can only change books added with a token' },
      { status: 403 },
    );
  }

  try {
    const body = await request.json();
    const input = parseBookInput(body);
    if ('error' in input) {
      return NextResponse.json({ error: input.error }, { status: 400 });
    }

    if (input.totalPages < book.currentPage) {
      return NextResponse.json(
        { error: 'Total pages cannot be less than current reading progress' },
        { status: 400 },
      );
    }

    const updated = await prisma.book.update({ where: { id }, data: input });

    // Genre, language and page count feed the completed-book badges.
    await recalculateSeasons(actor.user.id, [book.completedAt]);

    return NextResponse.json(updated);
  } catch (error) {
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
    include: { sessions: { select: { date: true, source: true } } },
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

  await recalculateSeasons(actor.user.id, [
    ...book.sessions.map((s) => s.date),
    book.completedAt,
  ]);

  return NextResponse.json({ success: true });
}
