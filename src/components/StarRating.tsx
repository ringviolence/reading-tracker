'use client';

/** Five clickable stars. Clicking the current rating clears it. */
export default function StarRating({
  value,
  onChange,
  size = 'text-2xl',
  disabled = false,
}: {
  value: number | null;
  onChange: (rating: number | null) => void;
  size?: string;
  disabled?: boolean;
}) {
  return (
    <div className="inline-flex items-center gap-0.5" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} star${n > 1 ? 's' : ''}`}
          title={value === n ? 'Clear rating' : `Rate ${n} of 5`}
          disabled={disabled}
          onClick={() => onChange(value === n ? null : n)}
          className={`${size} leading-none transition-colors disabled:opacity-50 ${
            value != null && n <= value ? 'text-amber-500' : 'text-gray-300 hover:text-amber-300'
          }`}
        >
          ★
        </button>
      ))}
    </div>
  );
}
