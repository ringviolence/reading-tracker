import { createHash } from 'crypto';
import sharp from 'sharp';
import { prisma } from './db';
import { safeFetch, SafeFetchError } from './safeFetch';

export class CoverError extends Error {}

const MAX_WIDTH = 600;
const MAX_HEIGHT = 900;

/** Identify JPEG, PNG, WebP or GIF by their first bytes rather than trusting headers. */
export function sniffImageType(data: Buffer): 'jpeg' | 'png' | 'webp' | 'gif' | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (data.length >= 6 && /^GIF8[79]a$/.test(data.subarray(0, 6).toString('latin1'))) return 'gif';
  if (data.length >= 12 && data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

/**
 * One WebP per book: at most 600 × 900, proportions kept, never enlarged,
 * photo rotation applied, metadata removed (sharp drops it unless asked).
 */
export async function processCoverImage(input: Buffer) {
  if (!sniffImageType(input)) {
    throw new CoverError('The file must be a JPEG, PNG, WebP or GIF image');
  }
  try {
    const { data, info } = await sharp(input)
      .rotate()
      .resize({ width: MAX_WIDTH, height: MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
    return { data, width: info.width, height: info.height, hash };
  } catch {
    throw new CoverError('The image could not be read');
  }
}

export async function saveCover(bookId: string, input: Buffer, sourceUrl: string | null) {
  const image = await processCoverImage(input);
  return prisma.bookCover.upsert({
    where: { bookId },
    create: { bookId, ...image, sourceUrl },
    update: { ...image, sourceUrl },
    select: { hash: true, width: true, height: true, sourceUrl: true },
  });
}

/** Download an image link once and store the copy. */
export async function saveCoverFromUrl(bookId: string, url: string) {
  let data: Buffer;
  try {
    ({ data } = await safeFetch(url));
  } catch (err) {
    if (err instanceof SafeFetchError) throw new CoverError(err.message);
    throw err;
  }
  return saveCover(bookId, data, url);
}

export function openLibraryCoverUrl(isbn: string): string {
  return `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-L.jpg?default=false`;
}

/**
 * Best-effort cover for a book being saved: the given link, or else Open Library
 * by ISBN when the book has no cover yet. Never throws; returns a message on failure.
 */
export async function tryAttachCover(
  bookId: string,
  { url, isbn }: { url?: string | null; isbn?: string | null },
): Promise<string | null> {
  try {
    if (url) {
      await saveCoverFromUrl(bookId, url);
      return null;
    }
    if (isbn) {
      const existing = await prisma.bookCover.findUnique({ where: { bookId }, select: { id: true } });
      if (!existing) await saveCoverFromUrl(bookId, openLibraryCoverUrl(isbn));
    }
    return null;
  } catch (err) {
    if (url) {
      return err instanceof CoverError ? err.message : 'The cover could not be saved';
    }
    return null; // A failed ISBN lookup is silent.
  }
}
