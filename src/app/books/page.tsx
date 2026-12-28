import Link from 'next/link';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { getCurrentUser } from '@/lib/auth';
import BookCard from '@/components/BookCard';
import SeriesCard from '@/components/SeriesCard';
import { bookInclude, serializeBook } from '@/lib/books';
import { serializeSeries, seriesInclude, sortSeries } from '@/lib/series';
import { SERIES_STATE_LABELS, SERIES_STATE_ORDER } from '@/lib/seriesProgress';

async function getBooks(userId: string) {
  const books = await prisma.book.findMany({
    where: { userId },
    include: bookInclude,
    orderBy: { createdAt: 'desc' },
  });

  return books.map(serializeBook);
}

async function getSeries(userId: string) {
  const series = await prisma.series.findMany({ where: { userId }, include: seriesInclude });
  return sortSeries(series.map(serializeSeries));
}

function Tabs({ view }: { view: 'all' | 'series' }) {
  const tab = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`px-4 py-2 -mb-px border-b-2 text-sm font-medium transition-colors ${
        active ? 'border-forest text-forest' : 'border-transparent text-gray-500 hover:text-ink'
      }`}
    >
      {label}
    </Link>
  );
  return (
    <nav className="flex gap-2 border-b border-gray-200">
      {tab('/books', 'All books', view === 'all')}
      {tab('/books?view=series', 'Series', view === 'series')}
    </nav>
  );
}

function Header() {
  return (
    <div className="flex items-center justify-between">
      <h1 className="text-3xl font-bold text-ink">My Books</h1>
      <Link
        href="/books/new"
        className="px-6 py-3 bg-forest text-white rounded-lg hover:bg-forest-dark transition-colors font-medium"
      >
        Add Book
      </Link>
    </div>
  );
}

async function SeriesView({ userId }: { userId: string }) {
  const series = await getSeries(userId);
  if (series.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
        <p>No series yet. Give a book a series in its details to see it here.</p>
      </div>
    );
  }
  return (
    <>
      {SERIES_STATE_ORDER.map((state) => {
        const group = series.filter((s) => s.state === state);
        if (group.length === 0) return null;
        return (
          <section key={state}>
            <h2 className="text-xl font-semibold text-ink mb-4">
              {SERIES_STATE_LABELS[state]} ({group.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {group.map((s) => (
                <SeriesCard key={s.id} series={s} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

export default async function BooksPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const user = await getCurrentUser();

  if (!user) {
    redirect('/login');
  }

  const { view } = await searchParams;
  if (view === 'series') {
    return (
      <div className="space-y-8">
        <Header />
        <Tabs view="series" />
        <SeriesView userId={user.id} />
      </div>
    );
  }

  const books = await getBooks(user.id);
  const currentlyReading = books.filter((b) => b.status === 'READING');
  // Finished books by finish date, newest first.
  const completed = books
    .filter((b) => b.status === 'COMPLETED')
    .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0));

  return (
    <div className="space-y-8">
      <Header />
      <Tabs view="all" />

      <section>
        <h2 className="text-xl font-semibold text-ink mb-4">
          Currently Reading ({currentlyReading.length})
        </h2>
        {currentlyReading.length === 0 ? (
          <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
            <p>No books in progress.</p>
            <Link href="/books/new" className="text-forest hover:underline">
              Add your first book
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {currentlyReading.map((book) => (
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
        )}
      </section>

      {completed.length > 0 && (
        <section>
          <h2 className="text-xl font-semibold text-ink mb-4">
            Completed ({completed.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {completed.map((book) => (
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
        </section>
      )}
    </div>
  );
}
