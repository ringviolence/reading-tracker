import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor, getCookieUser } from '@/lib/auth';
import { authorNameKey, renameAuthor } from '@/lib/authors';
import { bookInclude, serializeBook } from '@/lib/books';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getActor(request);
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const author = await prisma.author.findUnique({
    where: { id },
    include: {
      books: { include: { book: { include: bookInclude } }, orderBy: { book: { createdAt: 'desc' } } },
    },
  });
  if (!author || author.userId !== actor.user.id) {
    return NextResponse.json({ error: 'Author not found' }, { status: 404 });
  }

  return NextResponse.json({
    id: author.id,
    name: author.name,
    books: author.books.map((b) => serializeBook(b.book)),
  });
}

/**
 * Rename an author (cookie only). If the new name matches another of your
 * authors, the two are merged and the response's `id` is the one that remains.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCookieUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const author = await prisma.author.findUnique({ where: { id } });
  if (!author || author.userId !== user.id) {
    return NextResponse.json({ error: 'Author not found' }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!authorNameKey(name) || name.length > 200) {
    return NextResponse.json({ error: 'Name is required (max 200 characters)' }, { status: 400 });
  }

  const result = await renameAuthor(user.id, id, name);
  return NextResponse.json(result);
}
