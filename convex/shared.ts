// Shared between client and server (plain constants only — no Convex imports).

export const MODELS = [
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5 (fast & cheap)" },
  { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6 (balanced)" },
  { id: "claude-opus-4-8", label: "Claude Opus 4.8 (most capable)" },
] as const;

export const DEFAULT_MODEL = "claude-haiku-4-5";

export const DEFAULT_WRITING_SECONDS = 180;
export const MIN_WRITING_SECONDS = 30;
export const MAX_WRITING_SECONDS = 600;

export const GUESS_SECONDS = 30;

export const MAX_QUESTION_LENGTH = 300;
export const MAX_ANSWER_LENGTH = 1200;
export const MAX_NAME_LENGTH = 24;

// Shown as the "AI answer" if the API call fails for a question, so the
// round can still be played.
export const AI_FALLBACK_ANSWER =
  "Honestly, I'm stumped by this one. I started down a few different trains " +
  "of thought and none of them went anywhere I was happy with, so rather " +
  "than bluff my way through an answer I'll just admit it: I don't know. " +
  "I'd love to hear what everyone else came up with, though.";

export const NO_ANSWER_PLACEHOLDER = "(No answer was submitted in time.)";
