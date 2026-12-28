'use client';

import { useEffect, useId, useState } from 'react';
import AuthorsInput from './AuthorsInput';
import {
  FICTION_GENRES,
  GENRE_LABELS,
  LANGUAGES,
  NON_FICTION_GENRES,
  OTHER_GENRES,
  type Genre,
} from '@/types';

const inputClass =
  'w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest';
const labelClass = 'block text-sm font-medium text-gray-700 mb-1';

export interface BookFormDefaults {
  title?: string;
  subtitle?: string | null;
  authors?: string[];
  genre?: string;
  language?: string;
  totalPages?: number;
  publisher?: string | null;
  publishedYear?: number | null;
  originalYear?: number | null;
  isbn?: string | null;
  seriesName?: string | null;
  seriesNumber?: number | null;
}

/** Reads the fields below into an API body plus the chosen cover (file or link). */
export function readBookForm(formData: FormData) {
  const text = (name: string) => ((formData.get(name) as string | null) ?? '').trim();
  const year = (name: string) => (text(name) ? parseInt(text(name), 10) : null);
  const file = formData.get('coverFile');
  const seriesName = text('seriesName');
  const seriesNumber = text('seriesNumber');

  return {
    body: {
      title: text('title'),
      subtitle: text('subtitle') || undefined,
      authors: (formData.getAll('authors') as string[]).map((a) => a.trim()).filter(Boolean),
      genre: text('genre'),
      language: text('language'),
      totalPages: parseInt(text('totalPages'), 10),
      publisher: text('publisher') || null,
      publishedYear: year('publishedYear'),
      originalYear: year('originalYear'),
      isbn: text('isbn') || undefined,
      // An empty series name takes the book out of its series.
      series: seriesName
        ? { name: seriesName, number: seriesNumber ? parseFloat(seriesNumber) : null }
        : null,
    },
    cover: {
      file: file instanceof File && file.size > 0 ? file : null,
      url: text('coverLink') || null,
    },
  };
}

function GenreOptions() {
  const group = (label: string, genres: Genre[]) => (
    <optgroup label={label}>
      {genres.map((genre) => (
        <option key={genre} value={genre}>
          {GENRE_LABELS[genre]}
        </option>
      ))}
    </optgroup>
  );
  return (
    <>
      {group('Fiction', FICTION_GENRES)}
      {group('Non-Fiction', NON_FICTION_GENRES)}
      {group('Other', OTHER_GENRES)}
    </>
  );
}

/** Fields shared by the new-book and edit-book forms. */
export default function BookFormFields({
  defaults = {},
  hasCover = false,
}: {
  defaults?: BookFormDefaults;
  hasCover?: boolean;
}) {
  const publisherListId = useId();
  const seriesListId = useId();
  const [publishers, setPublishers] = useState<string[]>([]);
  const [seriesNames, setSeriesNames] = useState<string[]>([]);
  const thisYear = new Date().getFullYear();

  useEffect(() => {
    fetch('/api/publishers')
      .then((r) => (r.ok ? r.json() : []))
      .then(setPublishers)
      .catch(() => {});
    fetch('/api/series')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { name: string }[]) => setSeriesNames(list.map((s) => s.name)))
      .catch(() => {});
  }, []);

  return (
    <>
      <div>
        <label htmlFor="title" className={labelClass}>Title *</label>
        <input type="text" id="title" name="title" required defaultValue={defaults.title} className={inputClass} />
      </div>

      <div>
        <label htmlFor="subtitle" className={labelClass}>Subtitle</label>
        <input type="text" id="subtitle" name="subtitle" defaultValue={defaults.subtitle ?? ''} className={inputClass} />
      </div>

      <div>
        <span className={labelClass}>Authors *</span>
        <AuthorsInput defaultValue={defaults.authors} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_8rem] gap-4">
        <div>
          <label htmlFor="seriesName" className={labelClass}>Series</label>
          <input
            type="text" id="seriesName" name="seriesName" list={seriesListId} maxLength={200}
            defaultValue={defaults.seriesName ?? ''} placeholder="e.g. The Expanse" className={inputClass}
          />
          <datalist id={seriesListId}>
            {seriesNames.map((n) => <option key={n} value={n} />)}
          </datalist>
        </div>
        <div>
          <label htmlFor="seriesNumber" className={labelClass}>Number</label>
          <input
            type="number" id="seriesNumber" name="seriesNumber" min={0} step="any"
            defaultValue={defaults.seriesNumber ?? ''} placeholder="6, 2.5" className={inputClass}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="genre" className={labelClass}>Genre *</label>
          <select id="genre" name="genre" required defaultValue={defaults.genre ?? ''} className={inputClass}>
            <option value="">Select a genre...</option>
            <GenreOptions />
          </select>
        </div>
        <div>
          <label htmlFor="language" className={labelClass}>Language *</label>
          <select id="language" name="language" required defaultValue={defaults.language ?? 'English'} className={inputClass}>
            {LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>{lang}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="totalPages" className={labelClass}>Total Pages *</label>
          <input
            type="number" id="totalPages" name="totalPages" required min={1}
            defaultValue={defaults.totalPages} className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="publisher" className={labelClass}>Publisher</label>
          <input
            type="text" id="publisher" name="publisher" list={publisherListId}
            defaultValue={defaults.publisher ?? ''} className={inputClass}
          />
          <datalist id={publisherListId}>
            {publishers.map((p) => <option key={p} value={p} />)}
          </datalist>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="publishedYear" className={labelClass}>Edition year</label>
          <input
            type="number" id="publishedYear" name="publishedYear" min={1000} max={thisYear + 1}
            defaultValue={defaults.publishedYear ?? ''} placeholder="The edition you read" className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="originalYear" className={labelClass}>First published</label>
          <input
            type="number" id="originalYear" name="originalYear" min={-3000} max={thisYear + 1}
            defaultValue={defaults.originalYear ?? ''} placeholder="In any language" className={inputClass}
          />
        </div>
      </div>

      <div>
        <label htmlFor="isbn" className={labelClass}>ISBN</label>
        <input
          type="text" id="isbn" name="isbn" defaultValue={defaults.isbn ?? ''}
          placeholder="Used to find a cover on Open Library" className={inputClass}
        />
      </div>

      <fieldset className="space-y-3">
        <legend className={labelClass}>
          {hasCover ? 'Replace cover (optional)' : 'Cover (optional)'}
        </legend>
        <input
          type="file" name="coverFile" accept="image/jpeg,image/png,image/webp,image/gif,image/*"
          className="block w-full text-sm text-gray-600 file:mr-3 file:px-4 file:py-2 file:rounded-lg file:border-0 file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200"
        />
        <input
          type="url" name="coverLink" placeholder="…or paste an image link (https://…)"
          className={inputClass}
        />
        <p className="text-xs text-gray-400">
          A copy is stored with the book. Without one, a cover is looked up by ISBN.
        </p>
      </fieldset>
    </>
  );
}
