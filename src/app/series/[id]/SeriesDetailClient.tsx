'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import SeriesSlot, { slotDescription } from '@/components/SeriesSlot';
import { slotViews, readSummary } from '@/components/SeriesCard';
import {
  SERIES_STATE_LABELS,
  formatSeriesNumber,
  isMainNumber,
  type SeriesState,
  type SlotStatus,
} from '@/lib/seriesProgress';

interface SeriesBook {
  id: string;
  title: string;
  author: string;
  status: string;
  seriesNumber: number | null;
  coverUrl: string | null;
  rating: number | null;
}

interface Series {
  id: string;
  name: string;
  totalBooks: number | null;
  isComplete: boolean;
  readElsewhere: number[];
  following: boolean;
  author: string;
  state: SeriesState;
  readCount: number;
  nextNumber: number | null;
  slots: { number: number; status: SlotStatus; bookId: string | null; readElsewhere: boolean }[];
  books: SeriesBook[];
}

const inputClass =
  'w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest';

function Stars({ rating }: { rating: number | null }) {
  if (rating == null) return null;
  return (
    <span className="text-xs text-amber-500" aria-label={`Rated ${rating} of 5`}>
      {'★'.repeat(rating)}
      <span className="text-gray-300">{'★'.repeat(5 - rating)}</span>
    </span>
  );
}

export default function SeriesDetailClient({ series: initialSeries }: { series: Series }) {
  const router = useRouter();
  const [series, setSeries] = useState(initialSeries);
  const [error, setError] = useState<string | null>(null);
  const [openSlot, setOpenSlot] = useState<number | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [elsewhereInput, setElsewhereInput] = useState('');

  const isOpenEnded = series.totalBooks == null;
  // Books that don't count: no number, 0, or fractions such as 2.5.
  const extras = series.books.filter(
    (b) => !isMainNumber(b.seriesNumber) || (series.totalBooks != null && b.seriesNumber > series.totalBooks),
  );
  // Books sharing a main number with the one shown in its slot are listed under it.
  const sharing = (number: number, shownId: string | null) =>
    series.books.filter((b) => b.seriesNumber === number && b.id !== shownId);

  async function patch(data: Record<string, unknown>) {
    setIsBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/series/${series.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Failed to update series');
      setSeries(body);
      if (body.id !== series.id) router.replace(`/series/${body.id}`);
      router.refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  function setReadElsewhere(number: number, read: boolean) {
    const next = read
      ? [...series.readElsewhere, number]
      : series.readElsewhere.filter((n) => n !== number);
    setOpenSlot(null);
    return patch({ readElsewhere: next });
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const total = ((form.get('totalBooks') as string) ?? '').trim();
    const ok = await patch({
      name: form.get('name'),
      totalBooks: total ? parseInt(total, 10) : null,
      isComplete: form.get('isComplete') === 'on',
      following: form.get('following') === 'on',
    });
    if (ok) setIsEditing(false);
  }

  async function handleDelete() {
    setIsBusy(true);
    setError(null);
    const response = await fetch(`/api/series/${series.id}`, { method: 'DELETE' });
    if (response.ok) {
      router.push('/books?view=series');
      router.refresh();
    } else {
      setError((await response.json()).error || 'Failed to delete series');
      setIsBusy(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <Link href="/books?view=series" className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700">
        &larr; Back to Series
      </Link>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded">{error}</div>
      )}

      <div className="bg-white rounded-lg shadow p-6">
        {isEditing ? (
          <form onSubmit={handleSave} className="space-y-4">
            <h2 className="text-lg font-semibold text-ink">Edit Series</h2>
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-1">Name *</label>
              <input id="name" name="name" required maxLength={200} defaultValue={series.name} className={inputClass} />
              <p className="text-xs text-gray-500 mt-1">
                If another series already has this name, the two are merged.
              </p>
            </div>
            <div>
              <label htmlFor="totalBooks" className="block text-sm font-medium text-gray-700 mb-1">
                Main books published
              </label>
              <input
                id="totalBooks" name="totalBooks" type="number" min={1}
                defaultValue={series.totalBooks ?? ''} placeholder="Leave empty if open-ended"
                className={inputClass}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" name="isComplete" defaultChecked={series.isComplete}
                className="rounded border-gray-300 text-forest focus:ring-forest" />
              The series is finished (no more books coming)
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" name="following" defaultChecked={series.following}
                className="rounded border-gray-300 text-forest focus:ring-forest" />
              I plan to keep reading it
            </label>
            <div className="flex gap-3">
              <button type="submit" disabled={isBusy}
                className="px-5 py-2 bg-forest text-white rounded-lg hover:bg-forest-dark transition-colors font-medium disabled:opacity-50">
                {isBusy ? 'Saving...' : 'Save Changes'}
              </button>
              <button type="button" onClick={() => { setIsEditing(false); setError(null); }}
                className="px-5 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium">
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-ink">{series.name}</h1>
              {series.author && <p className="text-gray-600 mt-1">{series.author}</p>}
              <p className="text-sm text-gray-500 mt-2">
                {readSummary(series)} ·{' '}
                <span className="inline-block px-2 py-0.5 bg-sage text-forest text-xs rounded-full">
                  {SERIES_STATE_LABELS[series.state]}
                </span>
              </p>
              {series.nextNumber != null && (
                <p className="text-forest font-medium mt-2">Next up: book {series.nextNumber}</p>
              )}
            </div>
            <button onClick={() => setIsEditing(true)}
              className="px-4 py-2 text-sm bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors">
              Edit
            </button>
          </div>
        )}
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold text-ink mb-4">Books</h2>
        {series.slots.length === 0 ? (
          <p className="text-gray-500">No main books yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-4">
            {slotViews(series).map((slot) => (
              <li key={slot.number} className="w-24 relative">
                {slot.book ? (
                  <Link href={`/books/${slot.bookId}`} className="block w-fit p-1">
                    <SeriesSlot slot={slot} size="lg" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      slot.readElsewhere
                        ? setReadElsewhere(slot.number, false)
                        : setOpenSlot(openSlot === slot.number ? null : slot.number)
                    }
                    aria-expanded={slot.readElsewhere ? undefined : openSlot === slot.number}
                    title={slot.readElsewhere ? `${slotDescription(slot)} — click to undo` : slotDescription(slot)}
                    className="block p-1 rounded hover:bg-gray-50 disabled:opacity-50"
                  >
                    <SeriesSlot slot={slot} size="lg" />
                  </button>
                )}
                <p className="text-xs text-gray-500 mt-1">
                  #{formatSeriesNumber(slot.number)}
                  {slot.status === 'reading' && <span className="text-forest font-medium"> · reading</span>}
                </p>
                {slot.book ? (
                  <>
                    <p className="text-xs text-ink leading-tight line-clamp-2">{slot.book.title}</p>
                    <Stars rating={slot.book.rating} />
                  </>
                ) : (
                  slot.readElsewhere && <p className="text-xs text-gray-500">Read elsewhere</p>
                )}
                {sharing(slot.number, slot.bookId).map((b) => (
                  <Link key={b.id} href={`/books/${b.id}`} className="block text-xs text-gray-500 hover:underline">
                    also: {b.title}
                  </Link>
                ))}
                {openSlot === slot.number && (
                  <div className="absolute z-10 top-32 left-0 w-48 bg-white rounded-lg shadow-lg border border-gray-200 py-1 text-sm">
                    <button type="button" onClick={() => setReadElsewhere(slot.number, true)}
                      className="block w-full text-left px-3 py-2 hover:bg-gray-50">
                      I&apos;ve read this one
                    </button>
                    <Link
                      href={`/books/new?series=${encodeURIComponent(series.name)}&number=${slot.number}`}
                      className="block px-3 py-2 hover:bg-gray-50"
                    >
                      Add this book
                    </Link>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {isOpenEnded && (
          <form
            className="flex items-center gap-2 mt-6 text-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const n = parseInt(elsewhereInput, 10);
              if (n >= 1 && (await setReadElsewhere(n, true))) setElsewhereInput('');
            }}
          >
            <label htmlFor="elsewhere" className="text-gray-600">Read elsewhere: book</label>
            <input id="elsewhere" type="number" min={1} value={elsewhereInput}
              onChange={(e) => setElsewhereInput(e.target.value)}
              className="w-20 px-2 py-1 border border-gray-300 rounded" />
            <button type="submit" disabled={isBusy || !elsewhereInput}
              className="px-3 py-1 bg-gray-100 text-gray-700 rounded hover:bg-gray-200 disabled:opacity-50">
              Add
            </button>
          </form>
        )}
      </div>

      {extras.length > 0 && (
        <div className="bg-white rounded-lg shadow p-6">
          <h2 className="text-lg font-semibold text-ink mb-1">Extras</h2>
          <p className="text-sm text-gray-500 mb-4">Novellas, prequels and unnumbered books. They don&apos;t count towards the total.</p>
          <ul className="divide-y divide-gray-100">
            {extras.map((b) => (
              <li key={b.id} className="py-2 flex items-center gap-3">
                <span className="w-10 text-sm text-gray-500">
                  {b.seriesNumber != null ? `#${formatSeriesNumber(b.seriesNumber)}` : '—'}
                </span>
                <Link href={`/books/${b.id}`} className="flex-1 text-ink hover:text-forest hover:underline">
                  {b.title}
                </Link>
                <span className="text-xs text-gray-400">{b.status === 'COMPLETED' ? 'Read' : 'Reading'}</span>
                <Stars rating={b.rating} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-white rounded-lg shadow p-6 border border-red-200">
        <h2 className="text-lg font-semibold text-red-700 mb-2">Delete series</h2>
        <p className="text-sm text-gray-500 mb-4">Its books stay in the tracker, without a series.</p>
        {showDeleteConfirm ? (
          <div className="flex items-center gap-3">
            <span className="text-sm text-gray-700">Are you sure?</span>
            <button onClick={handleDelete} disabled={isBusy}
              className="px-4 py-2 bg-red-600 text-white text-sm rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50">
              {isBusy ? 'Deleting...' : 'Yes, Delete Series'}
            </button>
            <button onClick={() => setShowDeleteConfirm(false)}
              className="px-4 py-2 bg-gray-100 text-gray-700 text-sm rounded-lg hover:bg-gray-200 transition-colors">
              Cancel
            </button>
          </div>
        ) : (
          <button onClick={() => setShowDeleteConfirm(true)}
            className="px-4 py-2 bg-red-100 text-red-700 text-sm rounded-lg hover:bg-red-200 transition-colors">
            Delete This Series
          </button>
        )}
      </div>
    </div>
  );
}
