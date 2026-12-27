import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';

/** Publishers you've used before, A–Z, for suggestions. */
export async function GET(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rows = await prisma.book.findMany({
    where: { userId: actor.user.id, publisher: { not: null } },
    select: { publisher: true },
    distinct: ['publisher'],
    orderBy: { publisher: 'asc' },
  });

  return NextResponse.json(rows.map((r) => r.publisher));
}
