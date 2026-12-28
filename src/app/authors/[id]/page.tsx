import { redirect, notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import { bookInclude, serializeBook } from '@/lib/books';
import BookCard from '@/components/BookCard';
import RenameAuthor from './RenameAuthor';

export default async function AuthorPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { id } = await params;
  const author = await prisma.author.findUnique({
    where: { id },
    include: { books: { include: { book: { include: bookInclude } } } },
  });
  if (!author || author.userId !== user.id) notFound();

  // Reading first, then finished books by finish date, newest first.
  const books = author.books
    .map((b) => serializeBook(b.book))
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'READING' ? -1 : 1;
      return (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0);
    });

  return (
    <div className="space-y-8">
      <div className="bg-white rounded-lg shadow p-6">
        <RenameAuthor id={author.id} name={author.name} />
        <p className="text-sm text-gray-500 mt-1">
          {books.length} book{books.length !== 1 ? 's' : ''}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {books.map((book) => (
          <BookCard
            key={book.id}
            id={book.id}
            title={book.title}
            subtitle={book.subtitle}
            author={book.author}
            genre={book.genre}
            currentPage={book.currentPage}
            totalPages={book.totalPages}
            status={book.status}
            coverUrl={book.coverUrl}
            rating={book.rating}
            series={book.series}
          />
        ))}
      </div>
    </div>
  );
}
