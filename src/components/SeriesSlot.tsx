// Presentational only (no hooks), so server and client components can both use it.
import { formatSeriesNumber, type SlotStatus } from '@/lib/seriesProgress';

export interface SlotView {
  number: number;
  status: SlotStatus;
  readElsewhere: boolean;
  book: { title: string; coverUrl: string | null } | null;
}

const SIZES = {
  sm: { box: 'w-7 h-10 text-[10px]', check: 'text-sm' },
  lg: { box: 'w-20 h-28 text-sm', check: 'text-3xl' },
};

export function slotDescription(slot: SlotView): string {
  const n = `Book ${formatSeriesNumber(slot.number)}`;
  if (slot.book) return `${n}: ${slot.book.title}${slot.status === 'reading' ? ' (reading)' : ''}`;
  return slot.status === 'read' ? `${n}: read elsewhere` : `${n}: not read`;
}

/** A cover for books in the tracker, a check mark for read elsewhere, a numbered outline for unread. */
export default function SeriesSlot({ slot, size = 'sm' }: { slot: SlotView; size?: 'sm' | 'lg' }) {
  const s = SIZES[size];
  const reading = slot.status === 'reading';
  const frame = `${s.box} shrink-0 rounded flex items-center justify-center overflow-hidden ${
    reading ? 'ring-2 ring-offset-1 ring-forest' : ''
  }`;

  if (slot.book) {
    return slot.book.coverUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={slot.book.coverUrl} alt={slotDescription(slot)} title={slotDescription(slot)}
        className={`${frame} object-cover`} />
    ) : (
      <div className={`${frame} bg-gradient-to-br from-sky to-lavender text-white font-bold`}
        title={slotDescription(slot)} aria-label={slotDescription(slot)}>
        {formatSeriesNumber(slot.number)}
      </div>
    );
  }
  if (slot.status === 'read') {
    return (
      <div className={`${frame} bg-sage text-forest font-bold`}
        title={slotDescription(slot)} aria-label={slotDescription(slot)}>
        <span className={s.check}>✓</span>
      </div>
    );
  }
  return (
    <div className={`${frame} border-2 border-dashed border-gray-300 text-gray-400`}
      title={slotDescription(slot)} aria-label={slotDescription(slot)}>
      {formatSeriesNumber(slot.number)}
    </div>
  );
}
