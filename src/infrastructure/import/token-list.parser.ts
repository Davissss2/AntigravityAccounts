/**
 * Universal OAuth Token List Parser
 *
 * Parses standard Google OAuth refresh-token exports in JSON, CSV, TSV, or plain
 * text formats so users can bulk-import or migrate accounts from any external
 * tool or script without proprietary dependencies.
 */

export interface ParsedTokenEntry {
  refreshToken: string;
  email?: string;
  accessToken?: string;
  expiresAt?: number; // Unix timestamp in seconds
  alias?: string;
  projectId?: string;
}

export interface TokenListParseResult {
  entries: ParsedTokenEntry[];
  skippedInvalid: number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isValidEmail(value: string): boolean {
  return value.length > 3 && EMAIL_RE.test(value);
}

/**
 * Normalizes Unix seconds, Unix milliseconds, or ISO/RFC3339 timestamps to Unix seconds.
 */
function parseExpiresAtSeconds(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
      }
    }
    const ms = Date.parse(trimmed);
    if (Number.isFinite(ms) && ms > 0) {
      return Math.floor(ms / 1000);
    }
  }
  return undefined;
}

/**
 * Extracts a normalized token entry from an arbitrary JSON item (object or raw string).
 */
function parseJsonItem(item: unknown): ParsedTokenEntry | null {
  if (typeof item === 'string') {
    const token = item.trim();
    return token.length >= 10 ? { refreshToken: token } : null;
  }

  if (!item || typeof item !== 'object') {
    return null;
  }

  const obj = item as Record<string, unknown>;
  const nestedTokens =
    obj.tokens && typeof obj.tokens === 'object'
      ? (obj.tokens as Record<string, unknown>)
      : null;

  const refreshToken = cleanStr(
    obj.refresh_token ??
      obj.refreshToken ??
      obj.token ??
      nestedTokens?.refresh_token ??
      nestedTokens?.refreshToken
  );
  if (!refreshToken || refreshToken.length < 10) {
    return null;
  }

  const rawEmail = cleanStr(obj.email ?? obj.mail ?? obj.user ?? obj.account);
  const email = isValidEmail(rawEmail) ? rawEmail : undefined;

  const accessToken =
    cleanStr(
      obj.access_token ??
        obj.accessToken ??
        nestedTokens?.access_token ??
        nestedTokens?.accessToken
    ) || undefined;

  const expiresAt = parseExpiresAtSeconds(
    obj.expires_at ??
      obj.expiresAt ??
      obj.token_expires_at ??
      obj.expiry_date ??
      nestedTokens?.expires_at ??
      nestedTokens?.expiresAt
  );

  const alias = cleanStr(obj.alias ?? obj.label ?? obj.name) || undefined;
  const projectId = cleanStr(obj.project_id ?? obj.projectId) || undefined;

  return { refreshToken, email, accessToken, expiresAt, alias, projectId };
}

/**
 * Attempts to parse the raw content as JSON (array, wrapper object, or single object).
 */
function tryParseJsonTokenList(raw: string): TokenListParseResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  let items: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.accounts)) {
      items = obj.accounts;
    } else if (Array.isArray(obj.tokens)) {
      items = obj.tokens;
    } else if (Array.isArray(obj.data)) {
      items = obj.data;
    } else if (obj.refresh_token || obj.refreshToken) {
      items = [obj];
    }
  }

  if (!items) {
    return null;
  }

  const entries: ParsedTokenEntry[] = [];
  let skippedInvalid = 0;

  for (const item of items) {
    const entry = parseJsonItem(item);
    if (entry) {
      entries.push(entry);
    } else {
      skippedInvalid++;
    }
  }

  return deduplicateEntries(entries, skippedInvalid);
}

/**
 * Parses line-oriented CSV / TSV / plain text token lists.
 * Supported per line:
 *   - `1//0g...`
 *   - `email,refresh_token[,alias]` (also supports `;`, `\t`, or `email:refresh_token`)
 */
function parseDelimitedTokenList(raw: string): TokenListParseResult {
  const lines = raw.split(/\r?\n/);
  const entries: ParsedTokenEntry[] = [];
  let skippedInvalid = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) {
      continue;
    }

    // Skip CSV/TSV header lines (e.g. "email,refresh_token,alias")
    const lower = line.toLowerCase();
    if (
      (lower.includes('refresh_token') || lower.includes('refreshtoken')) &&
      !line.includes('1//')
    ) {
      continue;
    }

    // Bare refresh token line (standard Google OAuth refresh token or opaque token)
    if (!/[,;\t]/.test(line) && !line.includes('@')) {
      if (line.length >= 10 && !/\s/.test(line)) {
        entries.push({ refreshToken: line });
      } else {
        skippedInvalid++;
      }
      continue;
    }

    // Delimited line: comma, semicolon, tab, or colon between email and token
    let parts: string[];
    if (/[,;\t]/.test(line)) {
      parts = line.split(/[,;\t]/).map(p => p.trim().replace(/^["']|["']$/g, ''));
    } else {
      const colonIdx = line.indexOf(':');
      parts = colonIdx > 0
        ? [line.slice(0, colonIdx).trim(), line.slice(colonIdx + 1).trim()]
        : line.split(/\s+/);
    }

    if (parts.length >= 2 && isValidEmail(parts[0]) && parts[1].length >= 10) {
      entries.push({
        email: parts[0],
        refreshToken: parts[1],
        alias: parts[2] || undefined,
      });
    } else if (parts.length >= 2 && parts[0].length >= 10 && isValidEmail(parts[1])) {
      entries.push({
        refreshToken: parts[0],
        email: parts[1],
        alias: parts[2] || undefined,
      });
    } else {
      skippedInvalid++;
    }
  }

  return deduplicateEntries(entries, skippedInvalid);
}

function deduplicateEntries(
  entries: ParsedTokenEntry[],
  skippedInvalid: number
): TokenListParseResult {
  const seenTokens = new Set<string>();
  const seenEmails = new Set<string>();
  const unique: ParsedTokenEntry[] = [];

  for (const entry of entries) {
    if (seenTokens.has(entry.refreshToken)) continue;
    if (entry.email) {
      const emailKey = entry.email.toLowerCase();
      if (seenEmails.has(emailKey)) continue;
      seenEmails.add(emailKey);
    }
    seenTokens.add(entry.refreshToken);
    unique.push(entry);
  }

  return { entries: unique, skippedInvalid };
}

/**
 * Parses raw text (from a file or clipboard/input box) as a generic OAuth token list.
 */
export function parseUniversalTokenList(rawContent: string): TokenListParseResult {
  const trimmed = (rawContent || '').trim();
  if (!trimmed) {
    return { entries: [], skippedInvalid: 0 };
  }

  const jsonResult = tryParseJsonTokenList(trimmed);
  if (jsonResult) {
    return jsonResult;
  }

  return parseDelimitedTokenList(trimmed);
}
