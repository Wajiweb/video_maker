export function StickyPreviewStage({
  label = 'Your video preview appears in Step 5.',
}: {
  label?: string;
}) {
  return (
    <div className="border border-rule bg-paper-2 p-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">
        Preview
      </p>
      <div className="mx-auto mt-3 aspect-[9/16] w-full max-w-[220px] border border-dashed border-rule bg-paper" />
      <p className="mt-3 text-xs text-ink-3">{label}</p>
    </div>
  );
}
