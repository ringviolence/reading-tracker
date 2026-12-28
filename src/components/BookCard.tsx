'use client';

import { useState } from 'react';
import Link from 'next/link';
import ProgressBar from './ProgressBar';
import { GENRE_LABELS, Genre } from '@/types';
import { seriesLabel } from '@/lib/seriesProgress';

interface BookCardProps {
  id: string;
  title: string;
  subtitle?: string | null;
  author: string;
  genre: string;
  currentPage: number;
  totalPages: number;
  status: string;
  coverUrl?: string | null;
  rating?: number | null;
  series?: { name: string; number: number | null } | null;
}

export default function BookCard({
  id,
  title,
  subtitle,
  author,
  genre,
  currentPage,
  totalPages,
  status,
  coverUrl,
  rating,
  series,
}: BookCardProps) {
  const [imgError, setImgError] = useState(false);
  const isCompleted = status === 'COMPLETED';
  const genreLabel = GENRE_LABELS[genre as Genre] || genre;

  return (
    <Link href={`/books/${id}`} className="block bg-white rounded-lg shadow p-4 hover:shadow-md transition-shadow">
      <div className="flex gap-4">
        {coverUrl && !imgError ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverUrl}
            alt={title}
            className="w-16 h-24 object-cover rounded"
            onError={() => setImgError(true)}
          />
        ) : (
          <div className="w-16 h-24 bg-gradient-to-br from-sky to-lavender rounded flex items-center justify-center">
            <span className="text-white text-2xl font-bold">{title[0]}</span>
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-ink truncate">{title}</h3>
          {subtitle && <p className="text-sm text-gray-500 truncate">{subtitle}</p>}
          <p className="text-sm text-gray-600 truncate">{author}</p>
          {series && <p className="text-xs text-gray-500 truncate">{seriesLabel(series)}</p>}
          <p className="text-xs text-gray-400 mt-1">{genreLabel}</p>
          {isCompleted ? (
            <div className="flex items-center gap-2 mt-2">
              <span className="inline-block px-2 py-1 bg-sage text-forest text-xs rounded">
                Completed
              </span>
              {rating != null && (
                <span className="text-sm text-amber-500" aria-label={`Rated ${rating} of 5`}>
                  {'★'.repeat(rating)}
                  <span className="text-gray-300">{'★'.repeat(5 - rating)}</span>
                </span>
              )}
            </div>
          ) : (
            <div className="mt-2">
              <ProgressBar
                current={currentPage}
                total={totalPages}
                size="sm"
                color="bg-forest"
              />
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
