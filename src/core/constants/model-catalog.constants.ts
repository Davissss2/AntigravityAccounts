/**
 * Model Catalog Constants
 * Centralized mappings, aliases, and exclusion filters for AI models.
 */

export const EXCLUDED_MODEL_PREFIXES: readonly string[] = ['tab_', 'chat_', 'tap_'];

export const EXCLUDED_MODEL_SUBSTRINGS: readonly string[] = [
  'gemini-3-flash',
  'gemini-3.1-flash',
  'gemini-pro-agent',
  'gemini-2.5'
];

export const EXACT_MODEL_MAP: Record<string, string> = {
  // Gemini 3.8 Flash
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini 3.8 flash': 'Gemini 3.8 Flash',
  '3.8 flash': 'Gemini 3.8 Flash',
  '3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.8-flash-high': 'Gemini 3.8 Flash',
  'gemini 3.8 flash (high)': 'Gemini 3.8 Flash',
  '3.8 flash (high)': 'Gemini 3.8 Flash',
  'gemini-3.8-flash-tiered': 'Gemini 3.8 Flash',
  'gemini 3.8 flash tiered': 'Gemini 3.8 Flash',
  'gemini 3.8 flash (tiered)': 'Gemini 3.8 Flash',
  'gemini-3.8-flash-medium': 'Gemini 3.8 Flash',
  'gemini-3.8-flash-med': 'Gemini 3.8 Flash',
  'gemini 3.8 flash (med)': 'Gemini 3.8 Flash',
  '3.8 flash (med)': 'Gemini 3.8 Flash',
  'gemini-3.8-flash-extra-low': 'Gemini 3.8 Flash',
  'gemini-3.8-flash-low': 'Gemini 3.8 Flash',
  'gemini 3.8 flash (low)': 'Gemini 3.8 Flash',
  '3.8 flash (low)': 'Gemini 3.8 Flash',

  // Gemini 3.7 Flash
  'gemini-3.7-flash': 'Gemini 3.7 Flash',
  'gemini-3.7-flash-tiered': 'Gemini 3.7 Flash',
  'gemini 3.7 flash': 'Gemini 3.7 Flash',
  'gemini 3.7 flash tiered': 'Gemini 3.7 Flash',
  'gemini 3.7 flash (tiered)': 'Gemini 3.7 Flash',
  '3.7 flash': 'Gemini 3.7 Flash',
  '3.7-flash': 'Gemini 3.7 Flash',

  // Gemini 3.5 Flash
  'gemini-3.5-flash-extra-low': 'Gemini 3.5 Flash',
  'gemini 3.5 flash (low)': 'Gemini 3.5 Flash',
  'gemini 3.5 flash (med)': 'Gemini 3.5 Flash',
  'gemini-3.5-flash-low': 'Gemini 3.5 Flash',
  'gemini-3.5-flash-medium': 'Gemini 3.5 Flash',
  'gemini-3.5-flash-high': 'Gemini 3.5 Flash',
  'gemini-3.5-flash': 'Gemini 3.5 Flash',
  'gemini 3.5 flash': 'Gemini 3.5 Flash',
  'gemini 3.5 flash (high)': 'Gemini 3.5 Flash',
  'gemini 3.5 flash (medium)': 'Gemini 3.5 Flash',
  '3.5 flash (high)': 'Gemini 3.5 Flash',
  '3.5 flash (med)': 'Gemini 3.5 Flash',

  // Gemini 3.1 Pro
  'gemini-3.1-pro-low': 'Gemini 3.1 Pro',
  'gemini 3.1 pro (low)': 'Gemini 3.1 Pro',
  '3.1 pro (low)': 'Gemini 3.1 Pro',
  'gemini-3.1-pro-high': 'Gemini 3.1 Pro',
  'gemini 3.1 pro (high)': 'Gemini 3.1 Pro',
  '3.1 pro (high)': 'Gemini 3.1 Pro',

  // GPT-OSS 120B
  'gpt-oss-120b-medium': 'GPT-OSS 120B',
  'gpt-oss 120b': 'GPT-OSS 120B',
  'gpt-oss 120b (medium)': 'GPT-OSS 120B',

  // Gemini 4 (Neon / Hydrogen / Argon / Carbon / Helium / Nano Banana)
  'gemini-4-neon': 'Gemini 4 Neon',
  'gemini-4-neon-high': 'Gemini 4 Neon',
  'gemini-4-neon-medium': 'Gemini 4 Neon',
  'gemini-4-neon-low': 'Gemini 4 Neon',
  'gemini-4-neon-tiered': 'Gemini 4 Neon',
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-4-hydrogen-sonar': 'Gemini 4 Hydrogen',
  'gemini-4-hydrogen-high': 'Gemini 4 Hydrogen',
  'gemini-4-hydrogen-tiered': 'Gemini 4 Hydrogen',
  'gemini-4-hydrogen-tiered-high': 'Gemini 4 Hydrogen',
  'gemini-4-argon': 'Gemini 4 Argon',
  'gemini-4-argon-high': 'Gemini 4 Argon',
  'gemini-4-argon-medium': 'Gemini 4 Argon',
  'gemini-4-argon-low': 'Gemini 4 Argon',
  'gemini-4-carbon': 'Gemini 4 Carbon',
  'gemini-4-carbon-high': 'Gemini 4 Carbon',
  'gemini-4-carbon-medium': 'Gemini 4 Carbon',
  'gemini-4-carbon-low': 'Gemini 4 Carbon',
  'gemini-helium-medium': 'Gemini Helium',
  'gemini-nano-banana-3': 'Nano Banana 3',

  // Claude 5.5
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-sonnet-5-5-high': 'Claude Sonnet 5.5',
  'claude-sonnet-5-5-medium': 'Claude Sonnet 5.5',
  'claude-sonnet-5-5-low': 'Claude Sonnet 5.5',
  'claude-sonnet-5.5': 'Claude Sonnet 5.5',
  'claude sonnet 5.5': 'Claude Sonnet 5.5',
  'claude sonnet 5.5 (thinking)': 'Claude Sonnet 5.5',
  'sonnet 5.5': 'Claude Sonnet 5.5',
  'sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-5-5-sonnet': 'Claude Sonnet 5.5',
  'claude 5.5 sonnet': 'Claude Sonnet 5.5',
  'claude-sonnet-5-5-thinking': 'Claude Sonnet 5.5',
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-opus-5-5-high': 'Claude Opus 5.5',
  'claude-opus-5-5-medium': 'Claude Opus 5.5',
  'claude-opus-5-5-low': 'Claude Opus 5.5',
  'claude-opus-5.5': 'Claude Opus 5.5',
  'claude-opus-5-5-thinking': 'Claude Opus 5.5',
  'claude-opus-5.5-thinking': 'Claude Opus 5.5',
  'claude opus 5.5 (thinking)': 'Claude Opus 5.5',
  'claude opus 5.5': 'Claude Opus 5.5',
  'opus 5.5': 'Claude Opus 5.5',
  'opus-5-5': 'Claude Opus 5.5',
  'claude-5-5-opus': 'Claude Opus 5.5',
  'claude 5.5 opus': 'Claude Opus 5.5',

  // Claude 4.6
  'claude-sonnet-4-6': 'Claude Sonnet 4.6',
  'claude sonnet 4.6 (thinking)': 'Claude Sonnet 4.6',
  'sonnet 4.6': 'Claude Sonnet 4.6',
  'claude sonnet 4.6': 'Claude Sonnet 4.6',
  'claude-opus-4-6': 'Claude Opus 4.6',
  'claude-opus-4-6-thinking': 'Claude Opus 4.6',
  'claude opus 4.6 (thinking)': 'Claude Opus 4.6',
  'opus 4.6': 'Claude Opus 4.6',
  'claude opus 4.6': 'Claude Opus 4.6',

  // Claude 3.5
  'claude-sonnet-3-5': 'Claude Sonnet 3.5',
  'claude-sonnet-3.5': 'Claude Sonnet 3.5',
  'claude-3-5-sonnet': 'Claude Sonnet 3.5',
  'claude 3.5 sonnet': 'Claude Sonnet 3.5',
  'sonnet 3.5': 'Claude Sonnet 3.5',
  'sonnet-3-5': 'Claude Sonnet 3.5',
  'claude-opus-3-5': 'Claude Opus 3.5',
  'claude-opus-3.5': 'Claude Opus 3.5',
  'claude-3-5-opus': 'Claude Opus 3.5',
  'claude 3.5 opus': 'Claude Opus 3.5',
  'opus 3.5': 'Claude Opus 3.5',
  'opus-3-5': 'Claude Opus 3.5'
};
