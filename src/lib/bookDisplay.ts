// Pure helpers shared by server and client components.

export interface AuthorRef {
  id: string;
  name: string;
}

/** Same-origin cover address; `hash` changes with the image so it can be cached forever. */
export function coverUrl(bookId: string, cover: { hash: string } | null | undefined): string | null {
  return cover ? `/api/books/${bookId}/cover?v=${cover.hash}` : null;
}

/** "2015 (first published 2008)", or a single year when they're equal or one is missing. */
export function formatYears(publishedYear?: number | null, originalYear?: number | null): string | null {
  const fmt = (y: number) => (y < 0 ? `${-y} BC` : String(y));
  if (publishedYear != null && originalYear != null && publishedYear !== originalYear) {
    return `${fmt(publishedYear)} (first published ${fmt(originalYear)})`;
  }
  if (publishedYear != null) return fmt(publishedYear);
  if (originalYear != null) return `First published ${fmt(originalYear)}`;
  return null;
}
