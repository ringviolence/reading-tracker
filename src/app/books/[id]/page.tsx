import { redirect, notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { bookInclude, serializeBook } from '@/lib/books';
import BookDetailClient from './BookDetailClient';

async function getBook(id: string, userId: string) {
  const book = await prisma.book.findUnique({
    where: { id },
    include: {
      ...bookInclude,
      sessions: {
        orderBy: { date: 'desc' },
      },
    },
  });

  if (!book || book.userId !== userId) {
    return null;
  }

  return serializeBook(book);
}

export default async function BookDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ coverError?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect('/login');
  }

  const { id } = await params;
  const book = await getBook(id, user.id);

  if (!book) {
    notFound();
  }

  const { coverError } = await searchParams;

  return (
    <BookDetailClient
      book={JSON.parse(JSON.stringify(book))}
      initialError={coverError ? `The book was saved, but not its cover: ${coverError}` : null}
    />
  );
}
