'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function RenameAuthor({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/authors/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to rename author');
      setIsEditing(false);
      // A rename onto an existing author merges into it.
      if (data.id !== id) router.replace(`/authors/${data.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsSaving(false);
    }
  }

  if (!isEditing) {
    return (
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-bold text-ink">{name}</h1>
        <button
          onClick={() => { setValue(name); setIsEditing(true); }}
          className="px-4 py-2 text-sm bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors"
        >
          Rename
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-2">
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required
          maxLength={200}
          autoFocus
          className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest"
        />
        <button
          type="submit"
          disabled={isSaving || !value.trim()}
          className="px-5 py-2 bg-forest text-white rounded-lg hover:bg-forest-dark transition-colors font-medium disabled:opacity-50"
        >
          {isSaving ? 'Saving...' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => setIsEditing(false)}
          className="px-5 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium"
        >
          Cancel
        </button>
      </div>
      <p className="text-xs text-gray-500">
        If another author already has this name, the two are merged.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
