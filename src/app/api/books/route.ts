import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';
import { normalizeForMatch, parseBookInput } from '@/lib/validation';

export async function GET(request: NextRequest) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');

  const books = await prisma.book.findMany({
    where: { userId: actor.user.id, ...(status ? { status } : {}) },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json(books);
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

    if (actor.source === 'claude') {
      const title = normalizeForMatch(input.title);
      const author = normalizeForMatch(input.author);
      const existing = (
        await prisma.book.findMany({
          where: { userId: actor.user.id },
          select: { id: true, title: true, author: true },
        })
      ).find(
        (b) => normalizeForMatch(b.title) === title && normalizeForMatch(b.author) === author,
      );
      if (existing) {
        return NextResponse.json(
          { error: 'A book with this title and author already exists', existingBookId: existing.id },
          { status: 409 },
        );
      }
    }

    const book = await prisma.book.create({
      data: { userId: actor.user.id, ...input, source: actor.source },
    });

    return NextResponse.json(book, { status: 201 });
  } catch (error) {
    console.error('Error creating book:', error);
    return NextResponse.json({ error: 'Failed to create book' }, { status: 500 });
  }
}
