import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';
import {
  cleanSeriesName,
  deleteSeries,
  parseSeriesSettings,
  renameSeries,
  serializeSeries,
  seriesInclude,
  SeriesError,
} from '@/lib/series';

async function respondWithSeries(id: string, extra: Record<string, unknown> = {}) {
  const series = await prisma.series.findUniqueOrThrow({ where: { id }, include: seriesInclude });
  return NextResponse.json({ ...serializeSeries(series), ...extra });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const series = await prisma.series.findUnique({ where: { id } });
  if (!series || series.userId !== actor.user.id) {
    return NextResponse.json({ error: 'Series not found' }, { status: 404 });
  }
  return respondWithSeries(id);
}

/**
 * Settings: totalBooks, isComplete, readElsewhere, following (a token only on
 * series with source "claude"). `name` renames, cookie only; a name matching
 * another series merges into it, and the response's `id` is the one that remains.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const series = await prisma.series.findUnique({
    where: { id },
    include: { books: { select: { seriesNumber: true } } },
  });
  if (!series || series.userId !== actor.user.id) {
    return NextResponse.json({ error: 'Series not found' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Expected a JSON object' }, { status: 400 });
  }

  if (actor.source === 'claude') {
    if (body.name !== undefined) {
      return NextResponse.json({ error: 'Renaming a series requires logging in' }, { status: 403 });
    }
    if (series.source !== 'claude') {
      return NextResponse.json(
        { error: 'API tokens can only change series added with a token' },
        { status: 403 },
      );
    }
  }

  let name: string | null = null;
  if (body.name !== undefined) {
    name = cleanSeriesName(body.name);
    if (!name) return NextResponse.json({ error: 'name is required (max 200 characters)' }, { status: 400 });
  }

  const settings = parseSeriesSettings(body, series, series.books.map((b) => b.seriesNumber));
  if ('error' in settings) return NextResponse.json({ error: settings.error }, { status: 400 });

  try {
    await prisma.series.update({ where: { id }, data: settings });
    if (name !== null && name !== series.name) {
      const result = await renameSeries(actor.user.id, id, name);
      return respondWithSeries(result.id, { merged: result.merged });
    }
    return respondWithSeries(id, { merged: false });
  } catch (error) {
    if (error instanceof SeriesError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Error updating series:', error);
    return NextResponse.json({ error: 'Failed to update series' }, { status: 500 });
  }
}

/** Delete a series (cookie only). Its books stay, without a series. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (actor.source === 'claude') {
    return NextResponse.json({ error: 'Deleting a series requires logging in' }, { status: 403 });
  }

  const { id } = await params;
  const series = await prisma.series.findUnique({ where: { id } });
  if (!series || series.userId !== actor.user.id) {
    return NextResponse.json({ error: 'Series not found' }, { status: 404 });
  }

  await deleteSeries(id);
  return NextResponse.json({ success: true });
}
