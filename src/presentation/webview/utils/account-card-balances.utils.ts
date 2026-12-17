/**
 * Account Card Balances Utilities
 * Parses balances, filters models, computes countdowns and formats renewal times.
 */

import { I18nService } from '../../../i18n';
import {
  resolveModelDisplayName,
  normalizeModelKey,
  getModelBalanceEntry
} from '../../../core/utils/model.utils';

export interface ProcessedModel {
  key: string;
  rawKey?: string;
  value: number;
  resetTime?: string;
  sortOrder?: number;
}

export interface CreditBalance {
  key: string;
  value: number;
}

export function formatResetTime(resetTimeStr?: string): string {
  const i18n = I18nService.getInstance();
  if (!resetTimeStr) return i18n.t('webview.unspecified');
  const date = new Date(resetTimeStr);
  const diffMs = date.getTime() - Date.now();
  if (diffMs <= 0) return i18n.t('webview.availableNow');

  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24);
    const remainingHours = totalHours % 24;
    if (remainingHours === 0) {
      return i18n.t('webview.renewsInDaysMins', { days, mins });
    }
    return i18n.t('webview.renewsInDaysHoursMins', { days, hours: remainingHours, mins });
  }
  if (totalHours === 0 && mins === 0) {
    return '<1m';
  }

  return i18n.t('webview.renewsInHoursMins', { hours: totalHours, mins });
}

export function parseAccountBalances(balances?: Record<string, any>): {
  processedModels: ProcessedModel[];
  creditBalances: CreditBalance[];
} {
  const processedModels: ProcessedModel[] = [];
  const creditBalances: CreditBalance[] = [];
  if (!balances) return { processedModels, creditBalances };

  const allModelEntries: Array<{
    key: string;
    lowerKey: string;
    value: number;
    resetTime?: string;
    displayName?: string;
    isInternal?: boolean;
    isAgentModel?: boolean;
    sortOrder?: number;
  }> = [];

  for (const [k, rawV] of Object.entries(balances)) {
    if (!k) continue;
    const lowerKey = k.toLowerCase();

    let value: number;
    let resetTime: string | undefined;
    let displayName: string | undefined;
    let isInternal: boolean | undefined;
    let isAgentModel: boolean | undefined;
    let sortOrder: number | undefined;

    if (typeof rawV === 'object' && rawV !== null && 'value' in rawV) {
      const obj = rawV as any;
      value = typeof obj.value === 'number' ? obj.value : Number(obj.value);
      resetTime = obj.resetTime;
      if (typeof obj.displayName === 'string' && obj.displayName.trim()) {
        displayName = obj.displayName.trim();
      }
      if (obj.isInternal === true) isInternal = true;
      if (obj.isAgentModel === true) isAgentModel = true;
      if (typeof obj.sortOrder === 'number') sortOrder = obj.sortOrder;
    } else {
      value = typeof rawV === 'number' ? rawV : Number(rawV);
      if (value > 0) {
        creditBalances.push({ key: k, value });
      }
      continue;
    }

    allModelEntries.push({
      key: k,
      lowerKey,
      value,
      resetTime,
      displayName,
      isInternal,
      isAgentModel,
      sortOrder
    });
  }

  // Always exclude internal/tab/chat/tap models
  const nonInternal = allModelEntries.filter(
    m => !m.isInternal && !m.lowerKey.startsWith('chat') && !m.lowerKey.startsWith('tap') && !m.lowerKey.startsWith('tab')
  );

  // When fetchAvailableModels provided authoritative agentModelSorts, mirror the exact IDE model list.
  // Otherwise (legacy cached balances), fall back to excluding gemini-2.5 and -lite variants.
  const hasRealAgentList = nonInternal.some(m => m.isAgentModel);
  const filtered = hasRealAgentList
    ? nonInternal.filter(m => m.isAgentModel)
    : nonInternal
        .filter(m => !m.lowerKey.includes('gemini-2.5'))
        .filter(m => !m.lowerKey.match(/[-_\s]?lite$/i));

  const displayModelMap = new Map<string, ProcessedModel & { isAgentModel?: boolean }>();
  for (const entry of filtered) {
    const label = resolveModelDisplayName(entry.key, entry);
    if (!label) continue;
    const existing = displayModelMap.get(label);
    const shouldReplace = !existing
      || (entry.isAgentModel && !existing.isAgentModel)
      || (entry.key.includes('tiered') && !(existing.rawKey || '').includes('tiered'));
    if (shouldReplace) {
      displayModelMap.set(label, {
        key: label,
        rawKey: entry.key,
        value: entry.value,
        resetTime: entry.resetTime,
        sortOrder: entry.sortOrder,
        isAgentModel: entry.isAgentModel
      });
    }
  }

  const resultModels: ProcessedModel[] = Array.from(displayModelMap.values()).map(
    ({ key, rawKey, value, resetTime, sortOrder }) => ({ key, rawKey, value, resetTime, sortOrder })
  );
  resultModels.sort((a, b) => {
    const aCritical = a.value < 20;
    const bCritical = b.value < 20;
    const timeA = a.resetTime ? new Date(a.resetTime).getTime() : 0;
    const timeB = b.resetTime ? new Date(b.resetTime).getTime() : 0;

    if (aCritical && !bCritical) return 1;
    if (!aCritical && bCritical) return -1;
    if (aCritical && bCritical) {
      if (timeA && timeB && timeA !== timeB) return timeA - timeB;
      return a.value - b.value;
    }
    if (a.sortOrder !== undefined && b.sortOrder !== undefined && a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    if (a.value !== b.value) return b.value - a.value;
    if (timeA && timeB) return timeA - timeB;
    return a.key.localeCompare(b.key);
  });

  return { processedModels: resultModels, creditBalances };
}

export function resolvePreferredAndCountdown(
  processedModels: ProcessedModel[],
  effectivePreferred: string,
  rawBalances?: Record<string, any>
): {
  preferredModelData: ProcessedModel | null;
  nextResetTime?: string;
} {
  let preferredModelData: ProcessedModel | null = null;

  if (effectivePreferred) {
    const normalizedPref = normalizeModelKey(effectivePreferred).toLowerCase();
    let prefIdx = processedModels.findIndex(
      m => normalizeModelKey(m.key).toLowerCase() === normalizedPref ||
           m.key.toLowerCase() === normalizedPref ||
           m.key.toLowerCase() === effectivePreferred.toLowerCase()
    );
    if (prefIdx === -1) {
      prefIdx = processedModels.findIndex(m => {
        const k = m.key.toLowerCase();
        const normK = normalizeModelKey(m.key).toLowerCase();
        return k.includes(normalizedPref) || normalizedPref.includes(k) ||
               normK.includes(normalizedPref) || normalizedPref.includes(normK) ||
               k.replace(/\s+/g, '') === normalizedPref.replace(/\s+/g, '');
      });
    }

    if (prefIdx > -1) {
      const [prefModel] = processedModels.splice(prefIdx, 1);
      preferredModelData = prefModel;
    } else {
      const balanceEntry = getModelBalanceEntry(rawBalances, effectivePreferred);
      preferredModelData = balanceEntry || { key: effectivePreferred, value: 0 };
    }
  } else if (processedModels.length > 0) {
    preferredModelData = processedModels[0];
  }

  let nextResetTime: string | undefined = undefined;
  const now = Date.now();

  if (preferredModelData && preferredModelData.resetTime) {
    const prefTime = new Date(preferredModelData.resetTime).getTime();
    if (!isNaN(prefTime) && prefTime > now) {
      nextResetTime = preferredModelData.resetTime;
    }
  }

  const depletedWithReset = processedModels.filter(m => m.resetTime && m.value < 100);
  for (const m of depletedWithReset) {
    const t = new Date(m.resetTime!).getTime();
    if (!isNaN(t) && t > now) {
      if (!nextResetTime || t < new Date(nextResetTime).getTime()) {
        nextResetTime = m.resetTime;
      }
    }
  }

  if (!nextResetTime) {
    let minDiffMs = Infinity;
    for (const m of processedModels) {
      if (m.resetTime) {
        const t = new Date(m.resetTime).getTime();
        if (!isNaN(t) && t > now) {
          const diffMs = t - now;
          if (diffMs < minDiffMs) {
            minDiffMs = diffMs;
            nextResetTime = m.resetTime;
          }
        }
      }
    }
  }

  return { preferredModelData, nextResetTime };
}
