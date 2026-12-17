/**
 * Model Utilities
 *
 * Provides model key mapping and formatting to match display names in Antigravity IDE.
 * Filters out deprecated/unsupported models to keep UI clean and consistent.
 */

import {
  EXCLUDED_MODEL_PREFIXES,
  EXCLUDED_MODEL_SUBSTRINGS,
  EXACT_MODEL_MAP
} from '../constants/model-catalog.constants';

const EFFORT_SUFFIX_RE = /\s*\((?:extra[\s-]*low|minimal|low|med(?:ium)?|high|max|thinking|tiered)\)\s*$/i;

/**
 * Strips reasoning/effort suffixes such as "(Low)", "(Medium)", "(High)", "(Thinking)"
 * so variants sharing the same model quota collapse into one clean model entry.
 */
export function stripModelEffort(name: string): string {
  if (!name) return '';
  let cleaned = name.trim();
  while (EFFORT_SUFFIX_RE.test(cleaned)) {
    cleaned = cleaned.replace(EFFORT_SUFFIX_RE, '').trim();
  }
  return cleaned;
}

export function normalizeModelKey(key: string): string {
  if (!key) return '';
  let lower = stripModelEffort(key).toLowerCase().trim();
  if (lower.startsWith('models/')) {
    lower = lower.substring('models/'.length);
  }

  if (EXACT_MODEL_MAP[lower]) {
    return EXACT_MODEL_MAP[lower];
  }

  // Substring checks for Gemini variants
  if (lower.includes('3.8-flash') || lower.includes('3.8 flash')) return 'Gemini 3.8 Flash';
  if (lower.includes('helium')) return 'Gemini Helium';
  if (lower.includes('argon')) return 'Gemini 4 Argon';
  if (lower.includes('carbon')) return 'Gemini 4 Carbon';
  if (lower.includes('hydrogen')) return 'Gemini 4 Hydrogen';
  if (lower.includes('neon')) return 'Gemini 4 Neon';

  const friendly = getFriendlyModelName(key);
  return friendly || stripModelEffort(key);
}

/**
 * Resolves the real display name for a model entry returned by fetchAvailableModels,
 * stripping effort/thinking qualifiers so each model appears once without duplicate rows.
 */
export function resolveModelDisplayName(rawKey: string, rawEntry?: any): string | null {
  if (!rawKey) return null;
  let lower = rawKey.toLowerCase().trim();
  if (lower.startsWith('models/')) {
    lower = lower.substring('models/'.length);
  }
  if (EXCLUDED_MODEL_PREFIXES.some(prefix => lower.startsWith(prefix))) {
    return null;
  }
  if (EXCLUDED_MODEL_SUBSTRINGS.some(sub => lower.includes(sub))) {
    return null;
  }
  if (rawEntry && typeof rawEntry === 'object') {
    if (rawEntry.isInternal === true) return null;
    if (typeof rawEntry.displayName === 'string' && rawEntry.displayName.trim()) {
      const cleaned = stripModelEffort(rawEntry.displayName);
      if (/\blite\b/i.test(cleaned)) return null;
      return cleaned || null;
    }
  }
  return getFriendlyModelName(rawKey);
}

export function getFriendlyModelName(key: string): string | null {
  if (!key) return null;
  let lower = key.toLowerCase().trim();
  if (lower.startsWith('models/')) {
    lower = lower.substring('models/'.length);
  }

  // Exclude deprecated or internal models
  if (EXCLUDED_MODEL_PREFIXES.some(prefix => lower.startsWith(prefix))) {
    return null;
  }
  if (EXCLUDED_MODEL_SUBSTRINGS.some(sub => lower.includes(sub))) {
    return null;
  }

  if (EXACT_MODEL_MAP[lower]) {
    return EXACT_MODEL_MAP[lower];
  }

  if (lower.includes('3.8-flash') || lower.includes('3.8 flash')) return 'Gemini 3.8 Flash';
  if (lower.includes('helium')) return 'Gemini Helium';
  if (lower.includes('argon')) return 'Gemini 4 Argon';
  if (lower.includes('carbon')) return 'Gemini 4 Carbon';
  if (lower.includes('hydrogen')) return 'Gemini 4 Hydrogen';
  if (lower.includes('neon')) return 'Gemini 4 Neon';

  // Dynamic Claude version formatting
  if (lower.includes('sonnet') && (lower.includes('5-5') || lower.includes('5.5'))) return 'Claude Sonnet 5.5';
  if (lower.includes('opus') && (lower.includes('5-5') || lower.includes('5.5'))) return 'Claude Opus 5.5';
  if (lower.includes('sonnet') && (lower.includes('4-6') || lower.includes('4.6'))) return 'Claude Sonnet 4.6';
  if (lower.includes('opus') && (lower.includes('4-6') || lower.includes('4.6'))) return 'Claude Opus 4.6';
  if (lower.includes('sonnet') && (lower.includes('3-5') || lower.includes('3.5'))) return 'Claude Sonnet 3.5';
  if (lower.includes('opus') && (lower.includes('3-5') || lower.includes('3.5'))) return 'Claude Opus 3.5';

  if (lower.startsWith('claude-sonnet-')) {
    const version = lower
      .replace('claude-sonnet-', '')
      .replace(/-(?:extra-low|minimal|low|medium|med|high|max|thinking)$/i, '')
      .replace(/-/g, '.');
    return `Claude Sonnet ${version}`;
  }
  if (lower.startsWith('claude-opus-')) {
    const version = lower
      .replace('claude-opus-', '')
      .replace(/-(?:extra-low|minimal|low|medium|med|high|max|thinking)$/i, '')
      .replace(/-/g, '.');
    return `Claude Opus ${version}`;
  }
  if (lower.startsWith('claude-') && lower.endsWith('-all')) {
    const version = lower.replace('claude-', '').replace('-all', '').replace(/-/g, '.');
    return `Claude ${version}`;
  }

  // Fallback: title-case words without trailing effort token
  const baseKey = key.replace(/-(?:extra-low|minimal|low|medium|med|high|max|thinking|tiered)$/i, '');
  return stripModelEffort(
    baseKey
      .split(/[-_\s]+/)
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  );
}

export function getModelBalanceValue(balances: Record<string, any> | undefined, targetKey: string): number {
  const entry = getModelBalanceEntry(balances, targetKey);
  return entry ? entry.value : -1;
}

export function getModelBalanceEntry(
  balances: Record<string, any> | undefined,
  targetKey: string
): { key: string; value: number; resetTime?: string } | null {
  if (!balances || !targetKey) return null;
  const normalizedTarget = normalizeModelKey(targetKey).toLowerCase();
  const lowerTarget = targetKey.toLowerCase();

  const candidates: Array<{
    key: string;
    rawKey: string;
    displayName?: string;
    isAgentModel?: boolean;
    value: number;
    resetTime?: string;
  }> = [];

  for (const [k, v] of Object.entries(balances)) {
    if (!k) continue;
    const rawDisplayName = (typeof v === 'object' && v !== null && typeof v.displayName === 'string')
      ? stripModelEffort(v.displayName)
      : '';
    const rawDisplayLower = rawDisplayName.toLowerCase();
    const friendlyName = getFriendlyModelName(k);
    const normalizedK = normalizeModelKey(k);
    const resolvedLabel = rawDisplayName || friendlyName || normalizeModelKey(targetKey);

    if (
      (rawDisplayLower && (rawDisplayLower === lowerTarget || rawDisplayLower === normalizedTarget || rawDisplayLower.includes(lowerTarget) || lowerTarget.includes(rawDisplayLower))) ||
      (friendlyName && friendlyName.toLowerCase() === normalizedTarget) ||
      (friendlyName && friendlyName.toLowerCase() === lowerTarget) ||
      normalizedK.toLowerCase() === normalizedTarget ||
      k.toLowerCase() === lowerTarget ||
      k.toLowerCase().includes(normalizedTarget) ||
      normalizedTarget.includes(k.toLowerCase())
    ) {
      let value = 0;
      let resetTime: string | undefined;
      if (typeof v === 'object' && v !== null && 'value' in v) {
        value = typeof v.value === 'number' ? v.value : Number(v.value);
        resetTime = v.resetTime;
      } else {
        value = typeof v === 'number' ? v : Number(v);
      }
      candidates.push({
        key: resolvedLabel,
        rawKey: k,
        displayName: rawDisplayName || undefined,
        isAgentModel: Boolean(typeof v === 'object' && v !== null && v.isAgentModel),
        value: isNaN(value) ? 0 : value,
        resetTime
      });
    }
  }

  if (candidates.length > 0) {
    const exactDisplay = candidates.find(c => c.displayName && c.displayName.toLowerCase() === lowerTarget);
    if (exactDisplay) {
      return { key: exactDisplay.key, value: exactDisplay.value, resetTime: exactDisplay.resetTime };
    }
    const exact = candidates.find(c => c.rawKey.toLowerCase() === lowerTarget);
    if (exact) {
      return { key: exact.key, value: exact.value, resetTime: exact.resetTime };
    }
    const agentExact = candidates.find(c => c.isAgentModel);
    if (agentExact) {
      return { key: agentExact.key, value: agentExact.value, resetTime: agentExact.resetTime };
    }
    const canonical = candidates.find(c => c.rawKey.includes('tiered'));
    if (canonical) {
      return { key: canonical.key, value: canonical.value, resetTime: canonical.resetTime };
    }
    return { key: candidates[0].key, value: candidates[0].value, resetTime: candidates[0].resetTime };
  }

  // Claude 5.5 version match fallback
  if (normalizedTarget.includes('5.5') || lowerTarget.includes('5.5') || lowerTarget.includes('5-5')) {
    const isSonnet = normalizedTarget.includes('sonnet') || lowerTarget.includes('sonnet');
    const isOpus = normalizedTarget.includes('opus') || lowerTarget.includes('opus');
    for (const [k, v] of Object.entries(balances)) {
      if (!k) continue;
      const lowerK = k.toLowerCase();
      if (
        (lowerK.includes('5-5') || lowerK.includes('5.5')) &&
        ((isSonnet && lowerK.includes('sonnet')) ||
         (isOpus && lowerK.includes('opus')) ||
         (!isSonnet && !isOpus && lowerK.includes('claude')))
      ) {
        let value = 0;
        let resetTime: string | undefined;
        if (typeof v === 'object' && v !== null && 'value' in v) {
          value = typeof v.value === 'number' ? v.value : Number(v.value);
          resetTime = v.resetTime;
        } else {
          value = typeof v === 'number' ? v : Number(v);
        }
        return {
          key: getFriendlyModelName(k) || normalizeModelKey(targetKey),
          value: isNaN(value) ? 0 : value,
          resetTime
        };
      }
    }
  }

  // Thinking Claude match fallback
  if (lowerTarget.startsWith('claude ') && lowerTarget.endsWith(' (thinking)')) {
    const targetVersion = lowerTarget.replace('claude ', '').replace(' (thinking)', '');
    for (const [k, v] of Object.entries(balances)) {
      if (!k || !k.toLowerCase().includes('claude')) continue;
      const friendlyName = getFriendlyModelName(k);
      if (friendlyName && friendlyName.toLowerCase().includes(` ${targetVersion} `)) {
        let value = 0;
        let resetTime: string | undefined;
        if (typeof v === 'object' && v !== null && 'value' in v) {
          value = typeof v.value === 'number' ? v.value : Number(v.value);
          resetTime = v.resetTime;
        } else {
          value = typeof v === 'number' ? v : Number(v);
        }
        return {
          key: friendlyName,
          value: isNaN(value) ? 0 : value,
          resetTime
        };
      }
    }
  }

  return null;
}
