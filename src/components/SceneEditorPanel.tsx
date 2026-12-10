import { Trash2, UserPlus } from 'lucide-react';
import {
  CAMERA_MOVES,
  CHARACTER_ACTIONS,
  CHARACTER_EMOTIONS,
  KIT_SCENE_SETTINGS,
  SCENE_SETTINGS,
  SFX_OPTIONS,
  SHOT_TYPES,
  STICKMAN_ACCESSORIES,
  TRANSITIONS,
  WEATHER_TYPES,
  type CameraMove,
  type CharacterAction,
  type CharacterEmotion,
  type CharacterSlot,
  type Scene,
  type SceneSetting,
  type SfxType,
  type ShotType,
  type StickmanAccessory,
  type TransitionType,
  type WeatherType,
} from '../types/script';

interface SceneEditorPanelProps {
  scene: Scene;
  onPatch: (patch: Partial<Scene>) => void;
}

/** The first 16 settings are the hand-written worlds; the rest is the environment kit. */
const CORE_SCENE_SETTINGS = SCENE_SETTINGS.slice(
  0,
  SCENE_SETTINGS.length - KIT_SCENE_SETTINGS.length,
);

const SETTING_GROUPS: ReadonlyArray<{ label: string; options: readonly string[] }> = [
  { label: 'Original settings', options: CORE_SCENE_SETTINGS },
  { label: 'Environment kit locations', options: KIT_SCENE_SETTINGS },
];

const SELECT_CLASS =
  'mt-1 w-full field px-2 py-1.5 text-xs text-fg focus:border-brand max-sm:min-h-9';
const INPUT_CLASS =
  'mt-1 w-full field px-2 py-1.5 text-xs text-fg focus:border-brand max-sm:min-h-9';

const labelOf = (value: string): string => value.replace(/_/g, ' ');

interface SelectFieldProps {
  label: string;
  value: string | undefined;
  options?: readonly string[];
  groups?: ReadonlyArray<{ label: string; options: readonly string[] }>;
  /** When provided, adds a leading blank option; picking it yields an empty string. */
  blankLabel?: string;
  onChange: (next: string) => void;
}

function SelectField({
  label,
  value,
  options,
  groups,
  blankLabel,
  onChange,
}: SelectFieldProps) {
  const known = groups ? groups.flatMap((group) => group.options) : options ?? [];
  // A passthrough script can carry a value this build does not know about; keep it visible.
  const unlisted = value && !known.includes(value) ? value : null;

  return (
    <label className="block text-[11px] font-medium text-fg-3">
      {label}
      <select
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT_CLASS}
      >
        {blankLabel !== undefined ? <option value="">{blankLabel}</option> : null}
        {unlisted ? (
          <option value={unlisted}>{labelOf(unlisted)} (unlisted)</option>
        ) : null}
        {groups
          ? groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((option) => (
                  <option key={option} value={option}>
                    {labelOf(option)}
                  </option>
                ))}
              </optgroup>
            ))
          : known.map((option) => (
              <option key={option} value={option}>
                {labelOf(option)}
              </option>
            ))}
      </select>
    </label>
  );
}

function nextCharacterId(slots: readonly CharacterSlot[]): string {
  const taken = new Set(slots.map((slot) => slot.id));
  let index = 1;
  while (taken.has(`char_${index}`)) index += 1;
  return `char_${index}`;
}

/**
 * Full scene editor: place, weather & framing, audio, characters and text.
 * Every control routes through `onPatch` so the parsed script and the raw JSON
 * textarea are written together by the parent.
 */
export function SceneEditorPanel({ scene, onPatch }: SceneEditorPanelProps) {
  const characters = scene.characters ?? [];

  const patchCharacter = (index: number, patch: Partial<CharacterSlot>) => {
    onPatch({
      characters: characters.map((slot, slotIndex): CharacterSlot =>
        slotIndex === index ? { ...slot, ...patch } : slot,
      ),
    });
  };

  const addCharacter = () => {
    onPatch({
      characters: [...characters, { id: nextCharacterId(characters) }],
    });
  };

  const removeCharacter = (index: number) => {
    onPatch({
      characters: characters.filter((_, slotIndex) => slotIndex !== index),
    });
  };

  return (
    <div className="space-y-3 rounded-lg panel p-3">
      <section className="space-y-1.5">
        <p className="eyebrow text-fg-3">Place</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <SelectField
            label="Setting"
            value={scene.setting}
            groups={SETTING_GROUPS}
            blankLabel="Auto (infer from narration)"
            onChange={(next) =>
              onPatch({
                setting: next ? (next as SceneSetting) : undefined,
              })
            }
          />
        </div>
      </section>

      <section className="space-y-1.5">
        <p className="eyebrow text-fg-3">Weather &amp; framing</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <SelectField
            label="Weather"
            value={scene.weather}
            options={WEATHER_TYPES}
            blankLabel="None"
            onChange={(next) =>
              onPatch({ weather: next ? (next as WeatherType) : undefined })
            }
          />
          <SelectField
            label="Shot"
            value={scene.shot}
            options={SHOT_TYPES}
            blankLabel="Auto"
            onChange={(next) =>
              onPatch({ shot: next ? (next as ShotType) : undefined })
            }
          />
          <SelectField
            label="Camera"
            value={scene.camera}
            options={CAMERA_MOVES}
            onChange={(next) => onPatch({ camera: next as CameraMove })}
          />
          <SelectField
            label="Transition"
            value={scene.transition}
            options={TRANSITIONS}
            onChange={(next) => onPatch({ transition: next as TransitionType })}
          />
        </div>
      </section>

      <section className="space-y-1.5">
        <p className="eyebrow text-fg-3">Audio</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <SelectField
            label="SFX"
            value={scene.sfx}
            options={SFX_OPTIONS}
            onChange={(next) => onPatch({ sfx: next as SfxType })}
          />
        </div>
      </section>

      <section className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow text-fg-3">Characters ({characters.length})</p>
          <button
            type="button"
            onClick={addCharacter}
            className="inline-flex items-center gap-1 rounded border border-line bg-surface-2 px-2 py-1 text-[11px] text-fg-2 hover:bg-surface-5 press max-sm:min-h-9"
          >
            <UserPlus className="h-3 w-3 text-brand" />
            Add character
          </button>
        </div>

        {characters.length === 0 ? (
          <p className="text-[11px] text-fg-3">
            No character slots yet. Add one to set emotion, action, speech bubble
            or accessory.
          </p>
        ) : (
          <div className="space-y-2">
            {characters.map((slot, index) => (
              <div
                key={`character-${index}`}
                className="space-y-2 rounded-md border border-line bg-surface-2 p-2.5"
              >
                <div className="flex items-end gap-2">
                  <label className="block flex-1 text-[11px] font-medium text-fg-3">
                    Character id
                    <input
                      type="text"
                      value={slot.id}
                      onChange={(event) => {
                        const next = event.target.value;
                        // The schema requires a non-empty id, so an empty edit is dropped.
                        if (!next.trim()) return;
                        patchCharacter(index, { id: next });
                      }}
                      className={INPUT_CLASS}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => removeCharacter(index)}
                    className="inline-flex items-center gap-1 rounded border border-err/40 bg-surface-2 px-2 py-1.5 text-[11px] text-err hover:bg-surface-5 press max-sm:min-h-9"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <SelectField
                    label="Emotion"
                    value={slot.emotion}
                    options={CHARACTER_EMOTIONS}
                    blankLabel="Auto"
                    onChange={(next) =>
                      patchCharacter(index, {
                        emotion: next ? (next as CharacterEmotion) : undefined,
                      })
                    }
                  />
                  <SelectField
                    label="Action"
                    value={slot.action}
                    options={CHARACTER_ACTIONS}
                    blankLabel="Auto"
                    onChange={(next) =>
                      patchCharacter(index, {
                        action: next ? (next as CharacterAction) : undefined,
                      })
                    }
                  />
                  <SelectField
                    label="Accessory"
                    value={slot.stickmanAccessory}
                    options={STICKMAN_ACCESSORIES}
                    blankLabel="Auto (from role)"
                    onChange={(next) =>
                      patchCharacter(index, {
                        stickmanAccessory: next
                          ? (next as StickmanAccessory)
                          : undefined,
                      })
                    }
                  />
                </div>

                <label className="block text-[11px] font-medium text-fg-3">
                  Speech bubble
                  <input
                    type="text"
                    value={slot.speechBubble ?? ''}
                    onChange={(event) =>
                      patchCharacter(index, {
                        speechBubble: event.target.value || null,
                      })
                    }
                    placeholder="Optional line above the character"
                    className={INPUT_CLASS}
                  />
                </label>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-1.5">
        <p className="eyebrow text-fg-3">Text</p>
        <label className="block text-[11px] font-medium text-fg-3">
          Narration
          <textarea
            rows={3}
            value={scene.narration}
            onChange={(event) => onPatch({ narration: event.target.value })}
            className="mt-1 w-full field p-2 text-xs text-fg focus:border-brand"
          />
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="block text-[11px] font-medium text-fg-3">
            Overlay Text
            <input
              type="text"
              value={scene.overlayText ?? ''}
              onChange={(event) =>
                onPatch({ overlayText: event.target.value || null })
              }
              placeholder="Optional on-screen text"
              className={INPUT_CLASS}
            />
          </label>
          <label className="block text-[11px] font-medium text-fg-3">
            Second bubble
            <input
              type="text"
              value={scene.bubble2 ?? ''}
              onChange={(event) => onPatch({ bubble2: event.target.value || null })}
              placeholder="Optional second speech bubble"
              className={INPUT_CLASS}
            />
          </label>
        </div>
      </section>
    </div>
  );
}
