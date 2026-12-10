import { ArrowRight } from 'lucide-react';
import { Button } from '../ui';

interface HomeCtaBannerProps {
  onStart: () => void;
  onLoadDemo: () => void;
}

export function HomeCtaBanner({ onStart, onLoadDemo }: HomeCtaBannerProps) {
  return (
    <section className="mx-auto w-full max-w-[1160px] px-4 py-8 sm:px-6">
      <div className="overflow-hidden rounded-3xl bg-linear-to-r from-brand to-brand-hi p-6 text-on-brand shadow-raised sm:p-10">
        <h3 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">
          Apna pehla video abhi banao.
        </h3>
        <p className="mt-2 max-w-[46ch] text-sm leading-relaxed text-on-brand/90">
          Type a title, pick a length, and the studio handles the prompt, the script, the
          voice, the visuals and the edit.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button
            variant="cta"
            size="lg"
            onClick={onStart}
            className="rounded-full px-6 font-semibold"
          >
            Create a video
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button
            variant="secondary"
            size="lg"
            onClick={onLoadDemo}
            className="rounded-full border-transparent px-6 font-semibold"
          >
            Try the demo
          </Button>
        </div>
      </div>
    </section>
  );
}
