import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';
import { serializeSeries, seriesInclude, sortSeries } from '@/lib/series';

/** Your series with their calculated progress, grouped by state, most recently read first. */
export async function GET(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const series = await prisma.series.findMany({
    where: { userId: actor.user.id },
    include: seriesInclude,
  });
  return NextResponse.json(sortSeries(series.map(serializeSeries)));
}
