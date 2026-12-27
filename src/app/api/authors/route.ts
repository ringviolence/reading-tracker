import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';

/** Your authors, A–Z, with how many of your books each has. */
export async function GET(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const authors = await prisma.author.findMany({
    where: { userId: actor.user.id },
    select: { id: true, name: true, _count: { select: { books: true } } },
    orderBy: { name: 'asc' },
  });

  return NextResponse.json(
    authors.map(({ _count, ...a }) => ({ ...a, bookCount: _count.books })),
  );
}
