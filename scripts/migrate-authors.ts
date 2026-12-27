/**
 * One-time: turn each book's legacy `author` string into Author records.
 * Strings are split on commas and " and " (", and" counts as one separator).
 * Dry run by default; pass --apply to write.
 *
 *   npx tsx scripts/migrate-authors.ts [--apply]
 */
import { prisma } from '../src/lib/db';
import { setBookAuthors } from '../src/lib/authors';

const SEPARATOR = /\s*,\s*(?:and\s+)?|\s+and\s+/;

export function splitAuthorString(author: string): string[] {
  return author.split(SEPARATOR).map((a) => a.trim()).filter(Boolean);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const books = await prisma.book.findMany({
    where: { authors: { none: {} } },
    select: { id: true, userId: true, title: true, author: true },
    orderBy: { createdAt: 'asc' },
  });

  console.log(`${books.length} book(s) without author records${apply ? '' : ' (dry run)'}\n`);
  for (const book of books) {
    const names = splitAuthorString(book.author);
    const note = names.length > 1 ? `  SPLIT → ${names.map((n) => `"${n}"`).join(' · ')}` : '';
    console.log(`${book.title} — "${book.author}"${note}`);
    if (apply) await setBookAuthors(prisma, book.userId, book.id, names);
  }

  if (apply) {
    const count = await prisma.author.count();
    console.log(`\nDone. ${count} author(s) in total.`);
  } else {
    console.log('\nNothing written. Run again with --apply.');
  }
}

if (require.main === module) {
  main()
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
