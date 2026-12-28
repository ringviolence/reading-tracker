'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ProgressBar from '@/components/ProgressBar';
import BookFormFields, { readBookForm } from '@/components/BookFormFields';
import StarRating from '@/components/StarRating';
import { GENRE_LABELS, Genre } from '@/types';
import { localTodayKey } from '@/lib/dates';
import { formatYears, type AuthorRef } from '@/lib/bookDisplay';
import { seriesLabel } from '@/lib/seriesProgress';
import { uploadCover } from '@/lib/shrinkImage';

function AddedByClaude() {
  return (
    <span
      className="inline-block px-2 py-0.5 bg-lavender/30 text-ink/70 text-xs rounded-full align-middle"
      title="Added with an API token"
    >
      added by Claude
    </span>
  );
}

interface ReadingSession {
  id: string;
  date: string;
  startPage: number;
  endPage: number;
  pagesRead: number;
  source: string;
}

interface Book {
  id: string;
  title: string;
  subtitle?: string | null;
  author: string;
  authors: AuthorRef[];
  genre: string;
  language: string;
  totalPages: number;
  currentPage: number;
  status: string;
  coverUrl: string | null;
  isbn?: string | null;
  publisher?: string | null;
  publishedYear?: number | null;
  originalYear?: number | null;
  rating?: number | null;
  startedAt?: string | null;
  createdAt: string;
  completedAt?: string | null;
  source: string;
  series: { id: string; name: string; number: number | null } | null;
  sessions: ReadingSession[];
}

export default function BookDetailClient({
  book: initialBook,
  initialError = null,
}: {
  book: Book;
  initialError?: string | null;
}) {
  const router = useRouter();
  const [book, setBook] = useState(initialBook);
  const [imgError, setImgError] = useState(false);
  const [isSavingRating, setIsSavingRating] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState('');
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  const genreLabel = GENRE_LABELS[book.genre as Genre] || book.genre;
  const years = formatYears(book.publishedYear, book.originalYear);
  const hasSessions = book.sessions.length > 0;
  // A finished book without sessions: its dates are edited by hand.
  const isPastBook = book.status === 'COMPLETED' && !hasSessions;
  // The first session is the start for books with sessions.
  const startedOn = hasSessions
    ? book.sessions.reduce((a, b) => (a.date < b.date ? a : b)).date
    : book.startedAt;

  async function handleRating(rating: number | null) {
    setIsSavingRating(true);
    setError(null);
    try {
      const response = await fetch(`/api/books/${book.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating }),
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to save rating');
      }
      setBook({ ...book, rating });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsSavingRating(false);
    }
  }

  async function handleRemoveCover() {
    setError(null);
    const response = await fetch(`/api/books/${book.id}/cover`, { method: 'DELETE' });
    if (response.ok) {
      setBook({ ...book, coverUrl: null });
    } else {
      setError((await response.json()).error || 'Failed to remove cover');
    }
  }

  async function handleEditBook(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsSaving(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const { body, cover } = readBookForm(formData);
    const data = {
      ...body,
      ...(!hasSessions ? { startedAt: (formData.get('startedAt') as string) || null } : {}),
      ...(isPastBook ? { completedAt: formData.get('completedAt') as string } : {}),
    };

    try {
      const response = await fetch(`/api/books/${book.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (response.status === 401) {
        router.push('/login');
        return;
      }

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update book');
      }

      const updated = await response.json();
      let coverUrl = updated.coverUrl;
      try {
        coverUrl = (await uploadCover(book.id, cover))?.coverUrl ?? coverUrl;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save cover');
      }
      setBook({ ...book, ...updated, coverUrl, sessions: book.sessions });
      setImgError(false);
      setIsEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteBook() {
    setIsDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/books/${book.id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to delete book');
      }

      router.push('/books');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
      setIsDeleting(false);
    }
  }

  async function handleEditSessionDate(sessionId: string) {
    setError(null);

    try {
      const response = await fetch(`/api/sessions/${sessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: editingDate }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update session');
      }

      const updated = await response.json();
      setBook({
        ...book,
        sessions: book.sessions.map((s) =>
          s.id === sessionId ? { ...s, date: updated.date } : s
        ),
      });
      setEditingSessionId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    }
  }

  async function handleDeleteSession(sessionId: string) {
    setError(null);

    try {
      const response = await fetch(`/api/sessions/${sessionId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to delete session');
      }

      const deletedSession = book.sessions.find((s) => s.id === sessionId);
      const remainingSessions = book.sessions.filter((s) => s.id !== sessionId);

      // Check if deleted session was the latest (highest endPage)
      const wasLatest =
        deletedSession &&
        !book.sessions.some(
          (s) => s.id !== sessionId && s.endPage > deletedSession.endPage
        );

      let newCurrentPage = book.currentPage;
      let newStatus = book.status;

      if (wasLatest) {
        const previousSession = remainingSessions.length > 0
          ? remainingSessions.reduce((prev, curr) =>
              curr.endPage > prev.endPage ? curr : prev
            )
          : null;
        newCurrentPage = previousSession ? previousSession.endPage : 0;
        if (book.status === 'COMPLETED') {
          newStatus = 'READING';
        }
      }

      setBook({
        ...book,
        sessions: remainingSessions,
        currentPage: newCurrentPage,
        status: newStatus,
        ...(newStatus === 'READING' ? { completedAt: null } : {}),
      });
      setDeletingSessionId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    }
  }

  function formatDate(dateStr: string) {
    return new Date(dateStr.substring(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  }

  function toInputDate(dateStr: string) {
    return dateStr.substring(0, 10);
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <Link
        href="/books"
        className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700"
      >
        &larr; Back to Books
      </Link>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded">
          {error}
        </div>
      )}

      {/* Book Info Section */}
      <div className="bg-white rounded-lg shadow p-6">
        {isEditing ? (
          <form onSubmit={handleEditBook} className="space-y-4">
            <h2 className="text-lg font-semibold text-ink mb-4">Edit Book</h2>
            <BookFormFields
              hasCover={!!book.coverUrl}
              defaults={{
                title: book.title,
                subtitle: book.subtitle,
                authors: book.authors.map((a) => a.name),
                genre: book.genre,
                language: book.language,
                totalPages: book.totalPages,
                publisher: book.publisher,
                publishedYear: book.publishedYear,
                originalYear: book.originalYear,
                isbn: book.isbn,
                seriesName: book.series?.name,
                seriesNumber: book.series?.number,
              }}
            />
            {book.coverUrl && (
              <button
                type="button"
                onClick={handleRemoveCover}
                className="text-sm text-gray-500 hover:text-red-500"
              >
                Remove current cover
              </button>
            )}
            {!hasSessions && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="startedAt" className="block text-sm font-medium text-gray-700 mb-1">
                    Started
                  </label>
                  <input
                    type="date" id="startedAt" name="startedAt" max={localTodayKey()}
                    defaultValue={book.startedAt ? toInputDate(book.startedAt) : ''}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest"
                  />
                </div>
                {isPastBook && (
                  <div>
                    <label htmlFor="completedAt" className="block text-sm font-medium text-gray-700 mb-1">
                      Finished *
                    </label>
                    <input
                      type="date" id="completedAt" name="completedAt" required max={localTodayKey()}
                      defaultValue={book.completedAt ? toInputDate(book.completedAt) : ''}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest"
                    />
                  </div>
                )}
              </div>
            )}
            <div className="flex gap-3">
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 bg-forest text-white rounded-lg hover:bg-forest-dark transition-colors font-medium disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save Changes'}
              </button>
              <button
                type="button"
                onClick={() => { setIsEditing(false); setError(null); }}
                className="px-5 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div>
            <div className="flex items-start justify-between mb-4">
              <div className="flex gap-4">
                {(() => {
                  const coverSrc = book.coverUrl;
                  return coverSrc && !imgError ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={coverSrc}
                      alt={book.title}
                      className="w-20 h-28 object-cover rounded"
                      onError={() => setImgError(true)}
                    />
                  ) : (
                    <div className="w-20 h-28 bg-gradient-to-br from-sky to-lavender rounded flex items-center justify-center">
                      <span className="text-white text-3xl font-bold">{book.title[0]}</span>
                    </div>
                  );
                })()}
                <div>
                  <h1 className="text-2xl font-bold text-ink">{book.title}</h1>
                  {book.source === 'claude' && (
                    <div className="mt-1">
                      <AddedByClaude />
                    </div>
                  )}
                  {book.subtitle && (
                    <p className="text-gray-500">{book.subtitle}</p>
                  )}
                  {book.series && (
                    <p className="text-sm mt-1">
                      <Link
                        href={`/series/${book.series.id}`}
                        className="text-forest hover:underline"
                      >
                        {seriesLabel(book.series)}
                      </Link>
                    </p>
                  )}
                  <p className="text-gray-600 mt-1">
                    by{' '}
                    {book.authors.map((a, i) => (
                      <span key={a.id}>
                        {i > 0 && (i === book.authors.length - 1 ? ' and ' : ', ')}
                        <Link href={`/authors/${a.id}`} className="hover:text-forest hover:underline">
                          {a.name}
                        </Link>
                      </span>
                    ))}
                  </p>
                  <p className="text-sm text-gray-400 mt-1">{genreLabel} · {book.language}</p>
                  {(book.publisher || years) && (
                    <p className="text-sm text-gray-400 mt-1">
                      {[book.publisher, years].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  {book.isbn && (
                    <p className="text-xs text-gray-400 mt-1">ISBN: {book.isbn}</p>
                  )}
                </div>
              </div>
              <button
                onClick={() => setIsEditing(true)}
                className="px-4 py-2 text-sm bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors"
              >
                Edit
              </button>
            </div>
            <div className="mt-4">
              {book.status === 'COMPLETED' ? (
                <div className="flex items-center gap-3">
                  <span className="inline-block px-3 py-1 bg-sage text-forest text-sm rounded-full font-medium">
                    Completed
                  </span>
                  {book.completedAt && (
                    <span className="text-sm text-gray-400">
                      {startedOn ? `${formatDate(startedOn)} – ` : 'on '}
                      {formatDate(book.completedAt)}
                    </span>
                  )}
                  <StarRating
                    value={book.rating ?? null}
                    onChange={handleRating}
                    size="text-xl"
                    disabled={isSavingRating}
                  />
                </div>
              ) : (
                <>
                {startedOn && (
                  <p className="text-sm text-gray-400 mb-2">Started {formatDate(startedOn)}</p>
                )}
                <ProgressBar
                  current={book.currentPage}
                  total={book.totalPages}
                  label="Reading Progress"
                  color="bg-forest"
                />
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Reading Sessions Section */}
      <div className="bg-white rounded-lg shadow p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-ink">
            Reading Sessions ({book.sessions.length})
          </h2>
          {book.status === 'READING' && (
            <Link
              href={`/log?bookId=${book.id}`}
              className="px-3 py-1.5 text-sm bg-forest text-white rounded-lg hover:bg-forest-dark transition-colors font-medium"
            >
              Log reading
            </Link>
          )}
        </div>
        {book.sessions.length === 0 ? (
          <p className="text-gray-500 text-center py-4">No reading sessions logged yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 pr-4 font-medium text-gray-500">Date</th>
                  <th className="text-left py-2 pr-4 font-medium text-gray-500">Pages</th>
                  <th className="text-right py-2 pr-4 font-medium text-gray-500">Read</th>
                  <th className="text-right py-2 font-medium text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody>
                {book.sessions.map((session) => (
                  <tr key={session.id} className="border-b border-gray-100">
                    <td className="py-3 pr-4">
                      {editingSessionId === session.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="date"
                            value={editingDate}
                            onChange={(e) => setEditingDate(e.target.value)}
                            max={localTodayKey()}
                            className="px-2 py-1 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-forest focus:border-forest"
                          />
                          <button
                            onClick={() => handleEditSessionDate(session.id)}
                            className="text-forest hover:text-forest-dark text-xs font-medium"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingSessionId(null)}
                            className="text-gray-400 hover:text-gray-600 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingSessionId(session.id);
                            setEditingDate(toInputDate(session.date));
                          }}
                          className="text-ink hover:text-blue-500 transition-colors"
                          title="Click to edit date"
                        >
                          {formatDate(session.date)}
                        </button>
                      )}
                      {session.source === 'claude' && editingSessionId !== session.id && (
                        <span className="ml-2">
                          <AddedByClaude />
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-gray-600">
                      {session.startPage} &rarr; {session.endPage}
                    </td>
                    <td className="py-3 pr-4 text-right text-ink">
                      {session.pagesRead}
                    </td>
                    <td className="py-3 text-right">
                      {deletingSessionId === session.id ? (
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-xs text-gray-500">Delete?</span>
                          <button
                            onClick={() => handleDeleteSession(session.id)}
                            className="text-red-600 hover:text-red-800 text-xs font-medium"
                          >
                            Yes
                          </button>
                          <button
                            onClick={() => setDeletingSessionId(null)}
                            className="text-gray-400 hover:text-gray-600 text-xs"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setDeletingSessionId(session.id)}
                          className="text-gray-400 hover:text-red-500 transition-colors"
                          title="Delete session"
                        >
                          &times;
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Danger Zone */}
      <div className="bg-white rounded-lg shadow p-6 border border-red-200">
        <h2 className="text-lg font-semibold text-red-700 mb-2">Danger Zone</h2>
        <p className="text-sm text-gray-500 mb-4">
          Deleting this book will also remove all its reading sessions. This cannot be undone.
        </p>
        {showDeleteConfirm ? (
          <div className="flex items-center gap-3">
            <span className="text-sm text-gray-700">Are you sure?</span>
            <button
              onClick={handleDeleteBook}
              disabled={isDeleting}
              className="px-4 py-2 bg-red-600 text-white text-sm rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50"
            >
              {isDeleting ? 'Deleting...' : 'Yes, Delete Book'}
            </button>
            <button
              onClick={() => setShowDeleteConfirm(false)}
              className="px-4 py-2 bg-gray-100 text-gray-700 text-sm rounded-lg hover:bg-gray-200 transition-colors"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="px-4 py-2 bg-red-100 text-red-700 text-sm rounded-lg hover:bg-red-200 transition-colors"
          >
            Delete This Book
          </button>
        )}
      </div>
    </div>
  );
}
