import { HomeCtaBanner } from './HomeCtaBanner';
import { HomeComposer, type HomeComposerValue } from './HomeComposer';
import { HomeFaq } from './HomeFaq';
import { HomeFreePlan } from './HomeFreePlan';
import { HomeHero } from './HomeHero';
import { HomeHowItWorks } from './HomeHowItWorks';
import { HomeIdeas, type VideoIdea } from './HomeIdeas';
import { HomeStyles } from './HomeStyles';
import { SiteFooter } from './SiteFooter';
import type { VisualStyle } from '../../types/script';

interface HomeLandingProps {
  composer: HomeComposerValue;
  onComposerChange: (patch: Partial<HomeComposerValue>) => void;
  onStart: () => void;
  draftSummary: string | null;
  onResumeDraft: () => void;
  activeStyle: VisualStyle;
  onPickStyle: (style: VisualStyle) => void;
  onOpenPuzzle: () => void;
  onOpenLyric: () => void;
  onOpenSettings: () => void;
  configuredKeys: number;
  onLoadDemo: () => void;
}

export function HomeLanding({
  composer,
  onComposerChange,
  onStart,
  draftSummary,
  onResumeDraft,
  activeStyle,
  onPickStyle,
  onOpenPuzzle,
  onOpenLyric,
  onOpenSettings,
  configuredKeys,
  onLoadDemo,
}: HomeLandingProps) {
  const handleUseIdea = (idea: VideoIdea) => {
    onComposerChange({ topic: idea.title, style: idea.style });
    document
      .getElementById('create')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="flex flex-col">
      <HomeHero
        draftSummary={draftSummary}
        onResumeDraft={onResumeDraft}
        onStart={onStart}
      />

      <HomeComposer value={composer} onChange={onComposerChange} onStart={onStart} />

      <HomeHowItWorks />

      <HomeIdeas onUseIdea={handleUseIdea} />

      <HomeStyles
        activeStyle={activeStyle}
        onPickStyle={onPickStyle}
        onOpenPuzzle={onOpenPuzzle}
        onOpenLyric={onOpenLyric}
      />

      <HomeFreePlan
        configuredKeys={configuredKeys}
        onStart={onStart}
        onOpenSettings={onOpenSettings}
        onLoadDemo={onLoadDemo}
      />

      <HomeFaq />

      <HomeCtaBanner onStart={onStart} onLoadDemo={onLoadDemo} />

      <SiteFooter
        onOpenStory={onStart}
        onOpenPuzzle={onOpenPuzzle}
        onOpenLyric={onOpenLyric}
        onOpenSettings={onOpenSettings}
      />
    </div>
  );
}
