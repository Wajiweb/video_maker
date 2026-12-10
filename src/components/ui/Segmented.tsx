import { cn } from 'cn';
import { Tabs, TabsList, TabsTrigger } from '../shadcn/tabs';

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: SegmentedProps<T>) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => onChange(next as T)}
      className={cn('w-auto', className)}
    >
      <TabsList
        aria-label={ariaLabel}
        className="h-auto w-full flex-wrap gap-1 rounded-lg border border-line bg-surface-3 p-1"
      >
        {options.map((option) => (
          <TabsTrigger
            key={option.value}
            value={option.value}
            className="press h-auto rounded-md px-3 py-1.5 text-xs text-fg-2 hover:text-fg data-[state=active]:bg-fg data-[state=active]:font-semibold data-[state=active]:text-surface max-sm:min-h-9"
          >
            {option.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
