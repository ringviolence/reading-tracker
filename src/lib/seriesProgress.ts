// Pure series progress rules, shared by server and client components.
// Nothing here is stored: it is all worked out from the books in the tracker.

export type SeriesState = 'IN_PROGRESS' | 'CAUGHT_UP' | 'FINISHED' | 'OPEN_ENDED' | 'NOT_CONTINUING';

/** Group order on the Series tab. */
export const SERIES_STATE_ORDER: SeriesState[] = [
  'IN_PROGRESS',
  'CAUGHT_UP',
  'FINISHED',
  'OPEN_ENDED',
  'NOT_CONTINUING',
];

export const SERIES_STATE_LABELS: Record<SeriesState, string> = {
  IN_PROGRESS: 'In progress',
  CAUGHT_UP: 'Caught up',
  FINISHED: 'Finished',
  OPEN_ENDED: 'Open-ended',
  NOT_CONTINUING: 'Not continuing',
};

export interface SeriesSettings {
  totalBooks: number | null;
  isComplete: boolean;
  readElsewhere: number[];
  following: boolean;
}

export interface SeriesBookRef {
  id: string;
  title: string;
  status: string;
  seriesNumber: number | null;
  coverUrl: string | null;
  rating: number | null;
}

export type SlotStatus = 'read' | 'reading' | 'unread';

export interface SeriesSlot<B extends SeriesBookRef = SeriesBookRef> {
  number: number;
  status: SlotStatus;
  /** The book shown in the slot: a finished one first, else the one being read. */
  book: B | null;
  /** In readElsewhere (shown as a check mark when there is no book). */
  readElsewhere: boolean;
}

export interface SeriesProgress<B extends SeriesBookRef = SeriesBookRef> {
  state: SeriesState;
  readCount: number;
  nextNumber: number | null;
  /** Main books in number order: 1..totalBooks, or only the known ones when open-ended. */
  slots: SeriesSlot<B>[];
  /** Books that don't count: no number, 0, or a fraction such as 2.5. */
  extras: B[];
}

/** Main books have a whole number from 1 up. */
export function isMainNumber(n: number | null | undefined): n is number {
  return n != null && Number.isInteger(n) && n >= 1;
}

/** "6", "2.5" */
export function formatSeriesNumber(n: number): string {
  return String(n);
}

/** "The Expanse #6", or just the name without a number. */
export function seriesLabel(series: { name: string; number: number | null }): string {
  return series.number != null ? `${series.name} #${formatSeriesNumber(series.number)}` : series.name;
}

export function computeSeriesProgress<B extends SeriesBookRef>(
  settings: SeriesSettings,
  books: B[],
): SeriesProgress<B> {
  const { totalBooks, isComplete, following } = settings;
  const elsewhere = new Set(settings.readElsewhere);

  const byNumber = new Map<number, B[]>();
  const extras: B[] = [];
  for (const book of books) {
    const n = book.seriesNumber;
    // Numbers above the total are refused by the API; treat any as extras.
    if (isMainNumber(n) && (totalBooks == null || n <= totalBooks)) {
      byNumber.set(n, [...(byNumber.get(n) ?? []), book]);
    } else {
      extras.push(book);
    }
  }
  extras.sort((a, b) => (a.seriesNumber ?? Infinity) - (b.seriesNumber ?? Infinity));

  let numbers: number[];
  if (totalBooks != null) {
    numbers = Array.from({ length: totalBooks }, (_, i) => i + 1);
  } else {
    const known = new Set<number>(byNumber.keys());
    elsewhere.forEach((n) => known.add(n));
    numbers = Array.from(known).sort((a, b) => a - b);
  }

  const slots: SeriesSlot<B>[] = numbers.map((number) => {
    const here = byNumber.get(number) ?? [];
    const completed = here.find((b) => b.status === 'COMPLETED') ?? null;
    const reading = here.find((b) => b.status === 'READING') ?? null;
    const status: SlotStatus =
      completed || elsewhere.has(number) ? 'read' : reading ? 'reading' : 'unread';
    return { number, status, book: completed ?? reading, readElsewhere: elsewhere.has(number) };
  });

  const readCount = slots.filter((s) => s.status === 'read').length;
  const unread = slots.filter((s) => s.status === 'unread').map((s) => s.number);

  let state: SeriesState;
  if (totalBooks == null) state = 'OPEN_ENDED';
  else if (unread.length === 0) state = isComplete ? 'FINISHED' : 'CAUGHT_UP';
  else if (!following) state = 'NOT_CONTINUING';
  else state = 'IN_PROGRESS';

  // First unread after the highest read or reading number, else the lowest unread.
  let nextNumber: number | null = null;
  if (totalBooks != null && following && unread.length > 0) {
    const started = slots.filter((s) => s.status !== 'unread').map((s) => s.number);
    const highest = started.length > 0 ? Math.max(...started) : 0;
    nextNumber = unread.find((n) => n > highest) ?? unread[0];
  }

  return { state, readCount, nextNumber, slots, extras };
}
