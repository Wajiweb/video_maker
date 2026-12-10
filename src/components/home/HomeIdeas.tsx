import { ArrowRight } from 'lucide-react';
import type { VisualStyle } from '../../types/script';

export interface VideoIdea {
  title: string;
  category: string;
  style: VisualStyle;
  image: string;
}

export const VIDEO_IDEAS: VideoIdea[] = [
  {
    title: 'How a ₹10 chai stall earns ₹3 lakh a month',
    category: 'Business',
    style: 'flat_vector',
    image: '/images/idea-chai-stall.webp',
  },
  {
    title: 'The lost city of Hampi: rise and fall',
    category: 'History',
    style: 'mythology',
    image: '/images/idea-hampi.webp',
  },
  {
    title: 'The clever crow and the pot of water',
    category: 'Story',
    style: 'paper_cutout',
    image: '/images/idea-crow.webp',
  },
  {
    title: 'Inside a 3 AM convenience store',
    category: 'Horror',
    style: 'horror',
    image: '/images/idea-night-store.webp',
  },
];

interface HomeIdeasProps {
  onUseIdea: (idea: VideoIdea) => void;
}

export function HomeIdeas({ onUseIdea }: HomeIdeasProps) {
  return (
    <section
      id="video-ideas"
      className="mx-auto w-full max-w-[1160px] scroll-mt-24 px-4 py-8 sm:px-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold tracking-[-0.01em] text-fg sm:text-2xl">
            Video ideas to start with
          </h3>
          <p className="mt-1 text-sm text-fg-2">
            Pick one and it drops straight into the composer above.
          </p>
        </div>
      </div>

      <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {VIDEO_IDEAS.map((idea) => (
          <li key={idea.title} className="flex">
            <button
              type="button"
              onClick={() => onUseIdea(idea)}
              className="press group flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-surface-2 text-left shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:shadow-raised"
            >
              <span className="relative block aspect-[4/3] w-full overflow-hidden bg-surface-3">
                <img
                  src={idea.image}
                  alt=""
                  width={640}
                  height={480}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <span className="absolute left-2.5 top-2.5 rounded-full bg-surface-2/90 px-2.5 py-1 text-[11px] font-semibold text-fg shadow-card">
                  {idea.category}
                </span>
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-2 p-3.5">
                <span className="text-sm font-semibold leading-snug text-fg">
                  {idea.title}
                </span>
                <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-brand">
                  Use this title
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
