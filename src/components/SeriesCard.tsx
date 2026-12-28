import Link from 'next/link';
import SeriesSlot from './SeriesSlot';
import type { SerializedSeries } from '@/lib/series';

/** Slots with their book looked up from the series' books. */
export function slotViews<B extends { id: string; title: string; coverUrl: string | null }>(series: {
  slots: SerializedSeries['slots'];
  books: B[];
}) {
  return series.slots.map((slot) => ({
    ...slot,
    book: series.books.find((b) => b.id === slot.bookId) ?? null,
  }));
}

export function readSummary(series: Pick<SerializedSeries, 'readCount' | 'totalBooks'>) {
  return series.totalBooks != null
    ? `${series.readCount} of ${series.totalBooks} read`
    : `${series.readCount} read`;
}

export default function SeriesCard({ series }: { series: SerializedSeries }) {
  return (
    <Link
      href={`/series/${series.id}`}
      className="block bg-white rounded-lg shadow p-4 hover:shadow-md transition-shadow"
    >
      <h3 className="font-semibold text-ink truncate">{series.name}</h3>
      {series.author && <p className="text-sm text-gray-600 truncate">{series.author}</p>}
      <p className="text-sm text-gray-500 mt-1">{readSummary(series)}</p>
      <div className="flex flex-wrap gap-1.5 mt-3 p-0.5">
        {slotViews(series).map((slot) => (
          <SeriesSlot key={slot.number} slot={slot} />
        ))}
      </div>
      {series.nextNumber != null && (
        <p className="text-sm text-forest font-medium mt-3">Next up: book {series.nextNumber}</p>
      )}
    </Link>
  );
}
