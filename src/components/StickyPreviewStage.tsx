export function StickyPreviewStage({
  label = 'Your video preview appears in Step 5.',
}: {
  label?: string;
}) {
  return (
    <div className="panel p-3">
      <p className="eyebrow text-fg-3">
        Preview
      </p>
      <div className="mx-auto mt-3 flex aspect-[9/16] w-full max-w-[220px] items-center justify-center rounded-sm border border-line-strong bg-matte">
        <span className="eyebrow text-fg-4">No signal</span>
      </div>
      <p className="mt-3 text-xs text-fg-3">{label}</p>
    </div>
  );
}
