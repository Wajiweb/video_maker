const BASE =
  'w-full rounded-md border border-line-strong bg-surface-3 text-fg placeholder:text-fg-4 transition-colors hover:border-fg-3 focus:border-brand focus-visible:ring-[3px] focus-visible:ring-brand/25';

/** Text inputs, selects and textareas. */
export const inputClass = `${BASE} px-3 py-2 text-sm`;

/** Compact controls inside dense rows and tables. */
export const inputClassSm = `${BASE} px-2.5 py-1.5 text-xs`;

/** Numeric and code readouts where the monospace ramp is the point. */
export const inputClassMono = `${BASE} px-3 py-2 font-mono text-xs`;
