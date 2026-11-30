/**
 * Chat Transcript Utilities
 * Inspects transcript.jsonl tails to detect quota failures, active model, and open runs.
 */

import * as fs from 'fs';
import { Logger } from './logger';

export const QUOTA_KEYWORDS = [
  '503',
  '429',
  'unavailable',
  'resource_exhausted',
  'capacity',
  'quota',
  'quota exceeded',
  'quota exhausted',
  'out of quota',
  'model quota',
  'individual quota',
  'baseline quota',
  'limit reached',
  'reached your',
  'rate limit',
  'rate_limit',
  'too many requests',
  'no capacity available',
  'overloaded',
  'cuota'
];

export interface TranscriptTailInspection {
  isQuotaError: boolean;
  runStillOpen: boolean;
  lastModel?: string;
  lastStepIndex?: number;
  errorSignature?: string;
}

function extractEntryText(entry: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ['content', 'error', 'error_message', 'message', 'status_message', 'details']) {
    const value = entry[key];
    if (typeof value === 'string' && value.trim()) {
      parts.push(value);
    } else if (value && typeof value === 'object') {
      try {
        parts.push(JSON.stringify(value));
      } catch {
        // ignore serialization error
      }
    }
  }
  return parts.join(' ').toLowerCase();
}

function hasQuotaSignal(entry: Record<string, unknown>): boolean {
  const text = extractEntryText(entry);
  if (!text) {
    return false;
  }
  const status = String(entry.status || '').toLowerCase();
  const type = String(entry.type || '').toUpperCase();

  if (type === 'ERROR_MESSAGE' || status === 'error' || status === 'failed') {
    return QUOTA_KEYWORDS.some(kw => text.includes(kw));
  }

  // Only treat non-error entries as quota failures if they contain an explicit error context
  // AND are not normal planner/tool outputs discussing quota code.
  if (type === 'PLANNER_RESPONSE' || type === 'USER_INPUT' || type === 'GENERIC') {
    return false;
  }

  return QUOTA_KEYWORDS.some(
    kw =>
      text.includes(kw) &&
      (text.includes('error') ||
        text.includes('code 503') ||
        text.includes('code 429') ||
        text.includes('exhausted') ||
        text.includes('individual quota') ||
        text.includes('baseline quota'))
  );
}

export function isRunStillOpen(entries: Array<Record<string, unknown>>): boolean {
  if (!entries || entries.length === 0) {
    return false;
  }

  // Skip trailing system/notification injections to find the last real conversational turn.
  let last: Record<string, unknown> | null = null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const candidate = entries[i];
    if (!candidate || typeof candidate !== 'object') {
      continue;
    }
    const type = String(candidate.type || '').toUpperCase();
    if (type === 'SYSTEM_MESSAGE' || type === 'NOTIFICATION') {
      continue;
    }
    last = candidate;
    break;
  }
  if (!last) {
    return false;
  }

  const type = String(last.type || '').toUpperCase();
  const status = String(last.status || '').toUpperCase();
  const hasToolCalls = Array.isArray(last.tool_calls) && last.tool_calls.length > 0;
  const hasContent = String(last.content || '').trim().length > 0;

  if (['RUNNING', 'IN_PROGRESS', 'PENDING', 'QUEUED'].includes(status)) {
    return true;
  }
  if (type === 'ERROR_MESSAGE') {
    return false;
  }
  if (type === 'USER_INPUT') {
    return true;
  }
  if (type === 'GENERIC' || type === 'TOOL_RESPONSE' || type === 'TOOL_CALL') {
    return true;
  }
  if (type === 'PLANNER_RESPONSE') {
    return hasToolCalls || !hasContent;
  }
  if (hasToolCalls) {
    return true;
  }
  return !hasContent;
}

export function inspectTranscriptTail(transcriptPath: string): TranscriptTailInspection {
  const result: TranscriptTailInspection = {
    isQuotaError: false,
    runStillOpen: false
  };

  try {
    const stat = fs.statSync(transcriptPath);
    const bufferSize = Math.min(stat.size, 65536);
    const fd = fs.openSync(transcriptPath, 'r');
    const buffer = Buffer.alloc(bufferSize);
    fs.readSync(fd, buffer, 0, bufferSize, Math.max(0, stat.size - bufferSize));
    fs.closeSync(fd);

    const chunk = buffer.toString('utf-8');
    const lines = chunk.trim().split('\n').filter(Boolean);
    const tailLines = lines.slice(-25);

    const entries: Array<Record<string, unknown>> = [];
    for (const line of tailLines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === 'object') {
          entries.push(parsed as Record<string, unknown>);
        }
      } catch {
        // ignore partial/corrupt JSON line at chunk boundary
      }
    }

    if (entries.length === 0) {
      return result;
    }

    const lastEntry = entries[entries.length - 1];
    if (typeof lastEntry.step_index === 'number') {
      result.lastStepIndex = lastEntry.step_index;
    }

    // Extract the most recent model used in the conversation
    for (let i = entries.length - 1; i >= 0; i--) {
      const model = entries[i].model;
      if (typeof model === 'string' && model.trim()) {
        result.lastModel = model.trim();
        break;
      }
    }

    // Only treat quota errors at the very end of the conversation (last 3 non-system steps)
    // as an active interruption so historical errors from earlier turns do not false-trigger.
    let inspectedTurns = 0;
    for (let i = entries.length - 1; i >= 0 && inspectedTurns < 3; i--) {
      const entry = entries[i];
      const type = String(entry.type || '').toUpperCase();
      if (type === 'SYSTEM_MESSAGE' || type === 'NOTIFICATION') {
        continue;
      }
      inspectedTurns++;
      if (hasQuotaSignal(entry)) {
        result.isQuotaError = true;
        const stepId = entry.step_index ?? entry.created_at ?? i;
        result.errorSignature = `${stepId}:${type}:${String(entry.status || '')}`;
        break;
      }
      // If a newer completed assistant response exists after an old error, stop looking back.
      if (type === 'PLANNER_RESPONSE' && String(entry.status || '').toUpperCase() === 'DONE') {
        const hasTools = Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0;
        if (!hasTools && String(entry.content || '').trim().length > 0) {
          break;
        }
      }
    }

    result.runStillOpen = isRunStillOpen(entries);
  } catch (err: unknown) {
    Logger.getInstance().debug('[ChatTranscript] Error reading transcript tail', err);
  }

  return result;
}
