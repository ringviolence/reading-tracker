// Browser-only: keep uploads under Vercel's 4.5 MB request limit.

const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_EDGE = 2400;

/**
 * Returns the file unchanged when it is small enough; otherwise redraws it as
 * a JPEG at most 2400 px on its long edge. createImageBitmap applies the
 * photo's rotation, so the result is the right way up.
 */
export async function shrinkImageForUpload(file: File): Promise<Blob> {
  if (file.size <= MAX_UPLOAD_BYTES) return file;

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not read the image'))), 'image/jpeg', 0.9),
  );
}

/** Upload a picked file (or set a link) as the book's cover. Throws with the server's message. */
export async function uploadCover(bookId: string, cover: { file?: File | null; url?: string | null }) {
  let response: Response;
  if (cover.file) {
    const form = new FormData();
    form.append('file', await shrinkImageForUpload(cover.file), cover.file.name);
    response = await fetch(`/api/books/${bookId}/cover`, { method: 'PUT', body: form });
  } else if (cover.url) {
    response = await fetch(`/api/books/${bookId}/cover`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cover.url }),
    });
  } else {
    return null;
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Failed to save cover');
  return data as { coverUrl: string };
}
