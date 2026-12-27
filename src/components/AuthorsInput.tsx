'use client';

import { useEffect, useId, useState } from 'react';

const inputClass =
  'w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest';

/**
 * One or more authors, in order, with suggestions from your existing authors.
 * Renders an `authors` field per row, read with `formData.getAll('authors')`.
 */
export default function AuthorsInput({ defaultValue = [''] }: { defaultValue?: string[] }) {
  const listId = useId();
  const [names, setNames] = useState(defaultValue.length > 0 ? defaultValue : ['']);
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    fetch('/api/authors')
      .then((r) => (r.ok ? r.json() : []))
      .then((authors: { name: string }[]) => setSuggestions(authors.map((a) => a.name)))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-2">
      {names.map((name, i) => (
        <div key={i} className="flex gap-2">
          <input
            type="text"
            name="authors"
            list={listId}
            value={name}
            onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))}
            required={i === 0}
            aria-label={`Author ${i + 1}`}
            className={inputClass}
          />
          {names.length > 1 && (
            <button
              type="button"
              onClick={() => setNames(names.filter((_, j) => j !== i))}
              className="px-3 text-gray-400 hover:text-red-500"
              aria-label={`Remove author ${i + 1}`}
            >
              &times;
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => setNames([...names, ''])}
        className="text-sm text-forest hover:underline"
      >
        + Add another author
      </button>
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
}
