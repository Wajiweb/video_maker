import { Film } from 'lucide-react';

interface SiteFooterProps {
  onOpenStory: () => void;
  onOpenPuzzle: () => void;
  onOpenLyric: () => void;
  onOpenSettings: () => void;
}

export function SiteFooter({
  onOpenStory,
  onOpenPuzzle,
  onOpenLyric,
  onOpenSettings,
}: SiteFooterProps) {
  return (
    <footer className="mt-6 border-t border-line bg-surface-2/70">
      <div className="mx-auto w-full max-w-[1160px] px-4 py-10 sm:px-6">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-linear-to-b from-brand-hi to-brand text-on-brand">
                <Film className="h-4 w-4" />
              </span>
              <span className="text-base font-bold tracking-[-0.01em] text-fg">OpenGen</span>
            </span>
            <p className="mt-3 max-w-[30ch] text-xs leading-relaxed text-fg-3">
              One title in, one complete video out. Script, voice, visuals and edit — in
              your browser.
            </p>
          </div>

          <nav aria-label="Product">
            <p className="eyebrow text-fg-3">Product</p>
            <ul className="mt-3 space-y-2 text-xs text-fg-2">
              <li>
                <a href="#how-it-works" className="hover:text-brand">
                  How it works
                </a>
              </li>
              <li>
                <a href="#video-ideas" className="hover:text-brand">
                  Video ideas
                </a>
              </li>
              <li>
                <a href="#styles" className="hover:text-brand">
                  Styles
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-brand">
                  Questions
                </a>
              </li>
            </ul>
          </nav>

          <nav aria-label="Studios">
            <p className="eyebrow text-fg-3">Studios</p>
            <ul className="mt-3 space-y-2 text-xs text-fg-2">
              <li>
                <button type="button" onClick={onOpenStory} className="hover:text-brand">
                  Story / Explainer
                </button>
              </li>
              <li>
                <button type="button" onClick={onOpenPuzzle} className="hover:text-brand">
                  Puzzle / Quiz
                </button>
              </li>
              <li>
                <button type="button" onClick={onOpenLyric} className="hover:text-brand">
                  Lyrical Tower
                </button>
              </li>
            </ul>
          </nav>

          <nav aria-label="Keys and privacy">
            <p className="eyebrow text-fg-3">Keys & privacy</p>
            <ul className="mt-3 space-y-2 text-xs text-fg-2">
              <li>
                <button type="button" onClick={onOpenSettings} className="hover:text-brand">
                  API keys
                </button>
              </li>
              <li className="text-fg-3">Keys stay in this browser</li>
              <li className="text-fg-3">Media is never uploaded</li>
            </ul>
          </nav>
        </div>

        <p className="mt-8 border-t border-line pt-5 text-xs text-fg-3">
          © {new Date().getFullYear()} OpenGen. Videos are AI-assisted — review every video
          before you publish it.
        </p>
      </div>
    </footer>
  );
}
