export function StickyPreviewStage({
  label = 'Your video preview appears in Step 5.',
}: {
  label?: string;
}) {
  return (
    <div className="border border-line bg-surface-2 p-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-3">
        Preview
      </p>
      <div className="mx-auto mt-3 aspect-[9/16] w-full max-w-[220px] border border-dashed border-line bg-surface" />
      <p className="mt-3 text-xs text-fg-3">{label}</p>
    </div>
  );
}
