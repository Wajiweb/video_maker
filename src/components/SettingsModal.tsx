import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import {
  clearByokSettings,
  saveByokSettings,
  type ByokSettings,
} from '../store/settings';
import { useToast } from './ToastProvider';

interface SettingsModalProps {
  open: boolean;
  settings: ByokSettings;
  onClose: () => void;
  onChange: (next: ByokSettings) => void;
}

interface SecretFieldConfig {
  key: keyof ByokSettings;
  label: string;
  placeholder: string;
  hint: string;
}

const SECRET_FIELDS: SecretFieldConfig[] = [
  {
    key: 'geminiApiKey',
    label: 'Gemini API Key (Optional TTS)',
    placeholder: 'AIza...',
    hint: 'Used only when generating built-in voiceovers via gemini-3.8-flash-tts / gemini-3.8-flash-lite-tts.',
  },
  {
    key: 'groqApiKey',
    label: 'Groq API Key (Word Alignment)',
    placeholder: 'gsk_...',
    hint: 'Used for whisper-large-v3-turbo word-level timestamps. Offline fallback works without a key.',
  },
  {
    key: 'cloudflareAccountId',
    label: 'Cloudflare Account ID (Workers AI)',
    placeholder: '32-char hex account ID',
    hint: 'Found in your Cloudflare Dashboard URL or Workers AI overview.',
  },
  {
    key: 'cloudflareApiToken',
    label: 'Cloudflare API Token (Workers AI)',
    placeholder: 'Workers AI Read/Run token',
    hint: 'Used for parallel scene visual generation (@cf/black-forest-labs/flux-1-schnell or flux-2-klein-4b).',
  },
];

export function SettingsModal({
  open,
  settings,
  onClose,
  onChange,
}: SettingsModalProps) {
  const toast = useToast();
  const [draft, setDraft] = useState<ByokSettings>(settings);
  const [visibleFields, setVisibleFields] = useState<
    Partial<Record<keyof ByokSettings, boolean>>
  >({});

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setVisibleFields({});
    }
  }, [open, settings]);

  if (!open) {
    return null;
  }

  const toggleVisibility = (key: keyof ByokSettings) => {
    setVisibleFields((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    try {
      const saved = saveByokSettings(draft);
      onChange(saved);
      toast.success('API keys saved', 'Stored locally in browser localStorage.');
      onClose();
    } catch (err) {
      toast.error(
        'Failed to save API keys',
        err instanceof Error ? err.message : 'localStorage write rejected.',
      );
    }
  };

  const handleClear = () => {
    try {
      const cleared = clearByokSettings();
      setDraft(cleared);
      onChange(cleared);
      toast.info('API keys cleared', 'Removed all BYOK credentials from localStorage.');
    } catch (err) {
      toast.error(
        'Failed to clear API keys',
        err instanceof Error ? err.message : 'localStorage clear failed.',
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-settings-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="byok-settings-title" className="text-base font-semibold text-zinc-100">
                BYOK API Keys & Credentials
              </h2>
              <p className="text-xs text-zinc-400">
                Stored exclusively in browser localStorage
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 px-6 py-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Zero-server persistence: keys stay in your browser and are forwarded per-request
              through <code className="text-emerald-100">/api/proxy</code> only when you trigger
              an AI call.
            </span>
          </div>

          <div className="space-y-3.5">
            {SECRET_FIELDS.map((field) => {
              const isVisible = Boolean(visibleFields[field.key]);
              return (
                <div key={field.key} className="space-y-1">
                  <label
                    htmlFor={`byok-${field.key}`}
                    className="block text-xs font-medium text-zinc-200"
                  >
                    {field.label}
                  </label>
                  <div className="relative">
                    <input
                      id={`byok-${field.key}`}
                      type={isVisible ? 'text' : 'password'}
                      value={draft[field.key]}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={field.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 pr-10 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => toggleVisibility(field.key)}
                      aria-label={isVisible ? `Hide ${field.label}` : `Show ${field.label}`}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    >
                      {isVisible ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-500">{field.hint}</p>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-zinc-800 pt-4">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All Keys
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400 transition-colors"
              >
                Save Keys
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
