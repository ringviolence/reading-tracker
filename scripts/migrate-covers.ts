/**
 * One-time: store a copy of each book's current cover — its `coverImage` link,
 * or else the Open Library cover for its ISBN — and list the ones that failed.
 * Dry run by default; pass --apply to download and write.
 *
 *   npx tsx scripts/migrate-covers.ts [--apply]
 */
import { prisma } from '../src/lib/db';
import { openLibraryCoverUrl, saveCover, saveCoverFromUrl } from '../src/lib/covers';

const PAUSE_MS = 1500;
const DATA_URL = /^data:image\/[\w+.-]+;base64,/;

/** Covers pasted as an embedded `data:` image have nothing to download. */
function label(url: string) {
  return DATA_URL.test(url) ? `embedded image (${url.length} chars)` : url;
}

async function store(bookId: string, url: string) {
  if (DATA_URL.test(url)) {
    return saveCover(bookId, Buffer.from(url.replace(DATA_URL, ''), 'base64'), null);
  }
  return saveCoverFromUrl(bookId, url);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const books = await prisma.book.findMany({
    where: { cover: null },
    select: { id: true, title: true, coverImage: true, isbn: true },
    orderBy: { createdAt: 'asc' },
  });

  const withSource = books
    .map((b) => ({ ...b, url: b.coverImage || (b.isbn ? openLibraryCoverUrl(b.isbn) : null) }))
    .filter((b) => b.url);
  console.log(
    `${books.length} book(s) without a stored cover, ${withSource.length} with a link or ISBN` +
      (apply ? '' : ' (dry run)') + '\n',
  );

  const failed: { title: string; url: string; reason: string }[] = [];
  for (let i = 0; i < withSource.length; i++) {
    const book = withSource[i];
    if (!apply) {
      console.log(`would fetch  ${book.title} — ${label(book.url!)}`);
      continue;
    }
    if (i > 0 && !DATA_URL.test(book.url!)) await new Promise((r) => setTimeout(r, PAUSE_MS));
    try {
      const saved = await store(book.id, book.url!);
      console.log(`ok           ${book.title} (${saved.width}×${saved.height})`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      failed.push({ title: book.title, url: label(book.url!), reason });
      console.log(`FAILED       ${book.title} — ${reason}`);
    }
  }

  if (apply) {
    console.log(`\n${withSource.length - failed.length} stored, ${failed.length} failed.`);
    for (const f of failed) console.log(`  - ${f.title}: ${f.reason}\n    ${f.url}`);
  } else {
    console.log('\nNothing downloaded. Run again with --apply.');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
