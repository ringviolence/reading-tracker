import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getActor } from '@/lib/auth';
import { coverUrl } from '@/lib/bookDisplay';
import { CoverError, saveCover, saveCoverFromUrl } from '@/lib/covers';
import { MAX_DOWNLOAD_BYTES } from '@/lib/safeFetch';

// Downloading a cover link can take up to 10 seconds.
export const maxDuration = 30;

async function loadBook(request: NextRequest, id: string, { forWrite }: { forWrite: boolean }) {
  const actor = await getActor(request);
  if (!actor) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const book = await prisma.book.findUnique({ where: { id }, select: { userId: true, source: true } });
  if (!book) return { error: NextResponse.json({ error: 'Book not found' }, { status: 404 }) };
  if (book.userId !== actor.user.id) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 403 }) };
  }
  if (forWrite && actor.source === 'claude' && book.source !== 'claude') {
    return {
      error: NextResponse.json(
        { error: 'API tokens can only change covers of books added with a token' },
        { status: 403 },
      ),
    };
  }
  return { actor };
}

/** The stored cover, for its owner only. `?v=<hash>` makes the address change with the image. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const loaded = await loadBook(request, id, { forWrite: false });
  if (loaded.error) return loaded.error;

  const cover = await prisma.bookCover.findUnique({ where: { bookId: id } });
  if (!cover) return NextResponse.json({ error: 'No cover' }, { status: 404 });

  return new NextResponse(new Uint8Array(cover.data), {
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(cover.data.length),
      'Cache-Control': 'private, max-age=31536000, immutable',
      ETag: `"${cover.hash}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Set the cover from an uploaded image (multipart `file` or a raw image body) or `{ "url": "https://..." }`. */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const loaded = await loadBook(request, id, { forWrite: true });
  if (loaded.error) return loaded.error;

  const contentType = request.headers.get('content-type') ?? '';
  try {
    let saved;
    if (contentType.includes('application/json')) {
      const body = await request.json().catch(() => ({}));
      if (typeof body.url !== 'string' || !body.url.trim()) {
        return NextResponse.json({ error: 'Send an image file or { "url": "https://..." }' }, { status: 400 });
      }
      saved = await saveCoverFromUrl(id, body.url.trim());
    } else {
      let data: Buffer;
      if (contentType.includes('multipart/form-data')) {
        const file = (await request.formData()).get('file');
        if (!(file instanceof Blob)) {
          return NextResponse.json({ error: 'Missing file field "file"' }, { status: 400 });
        }
        data = Buffer.from(await file.arrayBuffer());
      } else {
        data = Buffer.from(await request.arrayBuffer());
      }
      if (data.length === 0) return NextResponse.json({ error: 'The file is empty' }, { status: 400 });
      if (data.length > MAX_DOWNLOAD_BYTES) {
        return NextResponse.json({ error: 'The image is larger than 10 MB' }, { status: 413 });
      }
      saved = await saveCover(id, data, null);
    }

    return NextResponse.json({ ...saved, coverUrl: coverUrl(id, saved) });
  } catch (error) {
    if (error instanceof CoverError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Error saving cover:', error);
    return NextResponse.json({ error: 'Failed to save cover' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const loaded = await loadBook(request, id, { forWrite: true });
  if (loaded.error) return loaded.error;

  await prisma.bookCover.deleteMany({ where: { bookId: id } });
  return NextResponse.json({ success: true });
}
