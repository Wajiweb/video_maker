import { ChevronDown } from 'lucide-react';

const QUESTIONS = [
  {
    q: 'What do I have to give?',
    a: 'A title, a look and a language. OpenGen builds the prompt in your browser; you paste it into ChatGPT, Gemini or Claude and bring the script back here.',
  },
  {
    q: 'Do I need an account?',
    a: 'No. There is no sign-up, no login and no server. Your keys and your media never leave this browser.',
  },
  {
    q: 'How long can a video be?',
    a: '60–90 seconds, 2–3 minutes or 4–5 minutes. Every export renders at 30 FPS in 1080p or 720p.',
  },
  {
    q: 'Which AI do I need?',
    a: 'None for the core styles — they are drawn entirely in the browser. Keys only unlock extras: AI scene images, word-level sync and a built-in voice.',
  },
  {
    q: 'What happens if my internet drops?',
    a: 'Nothing is lost. Drafts autosave locally and the core styles keep rendering offline. AI images, Groq sync and Gemini voice need a connection.',
  },
  {
    q: 'Is my API key safe?',
    a: 'It is stored only in this browser’s localStorage and sent straight to the provider you chose. OpenGen never saves it on a server.',
  },
];

export function HomeFaq() {
  return (
    <section
      id="faq"
      className="mx-auto w-full max-w-[980px] scroll-mt-24 px-4 py-8 sm:px-6"
    >
      <h3 className="text-xl font-bold tracking-[-0.01em] text-fg sm:text-2xl">
        Questions, answered
      </h3>

      <div className="mt-5 space-y-2.5">
        {QUESTIONS.map((item) => (
          <details
            key={item.q}
            className="group rounded-2xl border border-line bg-surface-2 px-4 py-3 shadow-card"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
              {item.q}
              <ChevronDown className="h-4 w-4 shrink-0 text-fg-3 transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-2 pb-1 text-sm leading-relaxed text-fg-2">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
