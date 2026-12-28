'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import BookFormFields, { readBookForm } from '@/components/BookFormFields';
import StarRating from '@/components/StarRating';
import { localTodayKey } from '@/lib/dates';
import { uploadCover } from '@/lib/shrinkImage';

const inputClass =
  'w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest';

export default function NewBookPage() {
  return (
    <Suspense>
      <NewBookForm />
    </Suspense>
  );
}

function NewBookForm() {
  const router = useRouter();
  // "Add this book" on a series page links here with ?series=…&number=…
  const searchParams = useSearchParams();
  const presetSeries = searchParams.get('series');
  const presetNumber = parseFloat(searchParams.get('number') ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alreadyRead, setAlreadyRead] = useState(false);
  const [rating, setRating] = useState<number | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const { body, cover } = readBookForm(formData);
    const data = {
      ...body,
      ...(alreadyRead
        ? {
            status: 'COMPLETED',
            completedAt: formData.get('completedAt') as string,
            startedAt: (formData.get('startedAt') as string) || null,
            rating,
          }
        : {}),
    };

    try {
      const response = await fetch('/api/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (response.status === 401) {
        router.push('/login');
        return;
      }

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to add book');
      }

      const book = await response.json();

      // The book is saved; a cover problem is shown on its page instead.
      let coverError: string | null = null;
      try {
        await uploadCover(book.id, cover);
      } catch (err) {
        coverError = err instanceof Error ? err.message : 'Failed to save cover';
      }

      router.push(
        coverError ? `/books/${book.id}?coverError=${encodeURIComponent(coverError)}` : '/books',
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsSubmitting(false);
    }
  }

  const today = localTodayKey();

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-bold text-ink mb-8">Add New Book</h1>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded mb-6">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow p-6 space-y-6">
        <BookFormFields
          defaults={{
            seriesName: presetSeries,
            seriesNumber: Number.isFinite(presetNumber) ? presetNumber : null,
          }}
        />

        <div className="border-t border-gray-100 pt-6 space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input
              type="checkbox"
              checked={alreadyRead}
              onChange={(e) => setAlreadyRead(e.target.checked)}
              className="rounded border-gray-300 text-forest focus:ring-forest"
            />
            I&apos;ve already read this
          </label>

          {alreadyRead && (
            <>
              <p className="text-xs text-gray-500">
                Books added as already read appear in your seasons and count as completed, but
                give no XP or badges.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="startedAt" className="block text-sm font-medium text-gray-700 mb-1">
                    Started
                  </label>
                  <input type="date" id="startedAt" name="startedAt" max={today} className={inputClass} />
                </div>
                <div>
                  <label htmlFor="completedAt" className="block text-sm font-medium text-gray-700 mb-1">
                    Finished *
                  </label>
                  <input
                    type="date" id="completedAt" name="completedAt" required max={today}
                    className={inputClass}
                  />
                </div>
              </div>
              <div>
                <span className="block text-sm font-medium text-gray-700 mb-1">Rating</span>
                <StarRating value={rating} onChange={setRating} />
              </div>
            </>
          )}
        </div>

        <div className="flex gap-4">
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 px-6 py-3 bg-forest text-white rounded-lg hover:bg-forest-dark transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSubmitting ? 'Adding...' : 'Add Book'}
          </button>
          <button
            type="button"
            onClick={() => router.back()}
            className="px-6 py-3 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
