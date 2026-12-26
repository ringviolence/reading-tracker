'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

interface ApiToken {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function SettingsPage() {
  const router = useRouter();
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [name, setName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchTokens() {
      const response = await fetch('/api/tokens');
      if (response.ok) {
        setTokens(await response.json());
      } else if (response.status === 401) {
        router.push('/login');
      }
      setIsLoading(false);
    }
    fetchTokens();
  }, [router]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setIsCreating(true);
    setError(null);
    setNewToken(null);

    try {
      const response = await fetch('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to create token');
      }
      const { token, ...created } = await response.json();
      setTokens([created, ...tokens]);
      setNewToken(token);
      setName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    setError(null);
    try {
      const response = await fetch(`/api/tokens/${id}`, { method: 'DELETE' });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to revoke token');
      }
      setTokens(
        tokens.map((t) => (t.id === id ? { ...t, revokedAt: new Date().toISOString() } : t)),
      );
      setRevokingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <h1 className="text-3xl font-bold text-ink">Settings</h1>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded">
          {error}
        </div>
      )}

      <div className="bg-white rounded-lg shadow p-6 space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-ink">API tokens</h2>
          <p className="text-sm text-gray-500 mt-1">
            A token lets Claude read your books and sessions and add new ones. It can only change
            or delete records it added itself.
          </p>
        </div>

        <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={100}
            placeholder="Token name, e.g. Claude"
            className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-forest focus:border-forest"
          />
          <button
            type="submit"
            disabled={isCreating || !name.trim()}
            className="px-5 py-2 bg-forest text-white rounded-lg hover:bg-forest-dark transition-colors font-medium disabled:opacity-50"
          >
            {isCreating ? 'Creating...' : 'Create token'}
          </button>
        </form>

        {newToken && (
          <div className="bg-sky/30 rounded-lg p-4 space-y-2">
            <p className="text-sm font-medium text-ink">
              Copy this token now. It won&apos;t be shown again.
            </p>
            <code className="block break-all bg-white rounded px-3 py-2 text-sm text-ink select-all">
              {newToken}
            </code>
          </div>
        )}

        {isLoading ? (
          <p className="text-gray-500 text-center py-4">Loading...</p>
        ) : tokens.length === 0 ? (
          <p className="text-gray-500 text-center py-4">No tokens yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 pr-4 font-medium text-gray-500">Name</th>
                  <th className="text-left py-2 pr-4 font-medium text-gray-500">Created</th>
                  <th className="text-left py-2 pr-4 font-medium text-gray-500">Last used</th>
                  <th className="text-right py-2 font-medium text-gray-500">Status</th>
                </tr>
              </thead>
              <tbody>
                {tokens.map((token) => (
                  <tr key={token.id} className="border-b border-gray-100">
                    <td className="py-3 pr-4 text-ink">{token.name}</td>
                    <td className="py-3 pr-4 text-gray-600">{formatDateTime(token.createdAt)}</td>
                    <td className="py-3 pr-4 text-gray-600">
                      {token.lastUsedAt ? formatDateTime(token.lastUsedAt) : 'Never'}
                    </td>
                    <td className="py-3 text-right">
                      {token.revokedAt ? (
                        <span className="text-xs text-gray-400">Revoked</span>
                      ) : revokingId === token.id ? (
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-xs text-gray-500">Revoke?</span>
                          <button
                            onClick={() => handleRevoke(token.id)}
                            className="text-red-600 hover:text-red-800 text-xs font-medium"
                          >
                            Yes
                          </button>
                          <button
                            onClick={() => setRevokingId(null)}
                            className="text-gray-400 hover:text-gray-600 text-xs"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setRevokingId(token.id)}
                          className="text-xs text-gray-500 hover:text-red-500 transition-colors"
                        >
                          Revoke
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
    </div>
  );
}
