/**
 * Smart Auto-Rotate Service
 *
 * Model-aware candidate selection, live chat quota-error detection, and anti-ping-pong
 * cooldown persistence so interrupted chats automatically rotate to a healthy account
 * with quota for the active model and seamlessly resume generation.
 */

import { Account, AccountStatus } from '../../core/domain/models/account.model';
import { ExtensionConfig } from '../../core/config/extension.config';
import { isEmailMatch } from '../../core/utils/account.utils';
import { getModelBalanceValue } from '../../core/utils/model.utils';
import { getPlanSortWeight } from '../../core/utils/plan.utils';
import { ChatResumeUtils, RecentChatActivityResult } from '../../core/utils/chat-resume.utils';
import { Logger } from '../../core/utils/logger';
import { AutoRotateGuardService } from './auto-rotate-guard.service';

const DEFAULT_COOLDOWN_MS = 10 * 60_000;
const STARTUP_ERROR_SKEW_MS = 5_000;

export interface AutoRotationContext {
  targetModel?: string | null;
  conversationId?: string;
  forceChatResume?: boolean;
  triggerSource?: 'quota-poll' | 'transcript-error' | 'refresh';
}

export class AutoRotateService {
  private static instance: AutoRotateService;
  private lastChatProbeTime = 0;
  private cachedChatActivity: RecentChatActivityResult | null = null;

  private constructor() {}

  static getInstance(): AutoRotateService {
    if (!AutoRotateService.instance) {
      AutoRotateService.instance = new AutoRotateService();
    }
    return AutoRotateService.instance;
  }

  /**
   * Reads active chat activity with a light 2s cache to avoid redundant disk reads
   * across parallel timers.
   */
  getRecentChatActivity(forceFresh: boolean = false): RecentChatActivityResult {
    const now = Date.now();
    if (!forceFresh && this.cachedChatActivity && now - this.lastChatProbeTime < 2000) {
      return this.cachedChatActivity;
    }
    const timeoutSec = ExtensionConfig.getInstance().getAutoResumeTimeoutSeconds();
    const activity = ChatResumeUtils.detectRecentChatActivity(timeoutSec);
    this.cachedChatActivity = activity;
    this.lastChatProbeTime = now;
    return activity;
  }

  /**
   * Resolves which model quota should govern monitoring and candidate ranking:
   * prioritizes the model actively used in the current chat over the static preferredModel.
   */
  resolveEffectiveModel(preferredModel?: string | null, activity?: RecentChatActivityResult): string | null {
    const chat = activity ?? this.getRecentChatActivity();
    if (chat.activeModel && (chat.wasWorking || chat.isQuotaError || chat.elapsedSec <= 180)) {
      return chat.activeModel;
    }
    return preferredModel || null;
  }

  /**
   * Checks whether an account has 0% quota on the active target model or is depleted overall.
   */
  isTargetModelDepleted(account: Account, targetModel?: string | null): boolean {
    if (!account) {
      return false;
    }
    if (account.status === AccountStatus.DEPLETED) {
      return true;
    }
    if (!targetModel || !account.balances) {
      return false;
    }
    const modelQuota = getModelBalanceValue(account.balances, targetModel);
    return modelQuota === 0;
  }

  async recordRotationOut(fromEmail: string, targetModel?: string | null, cooldownMs: number = DEFAULT_COOLDOWN_MS): Promise<void> {
    if (!fromEmail) {
      return;
    }
    AutoRotateGuardService.getInstance().recordCooldown(fromEmail, targetModel, cooldownMs);
  }

  isOnCooldown(email: string, targetModel?: string | null): boolean {
    return AutoRotateGuardService.getInstance().isOnCooldown(email, targetModel);
  }

  isErrorSignatureHandled(signature?: string): boolean {
    return AutoRotateGuardService.getInstance().isErrorSignatureHandled(signature);
  }

  async markErrorSignatureHandled(signature?: string): Promise<void> {
    AutoRotateGuardService.getInstance().markErrorSignatureHandled(signature);
  }

  /**
   * Detects a fresh, unhandled quota/capacity interruption in the live chat transcript.
   * Strictly ignores historical errors predating IDE startup or the last rotation, and
   * uses transcript/error timestamps rather than SQLite WAL mtime (which gets touched on boot).
   */
  detectLiveChatQuotaInterrupt(activeEmail?: string): RecentChatActivityResult | null {
    const guard = AutoRotateGuardService.getInstance();
    const decision = guard.evaluateAutoRotateGuard(activeEmail || '');
    if (!decision.allowed) {
      return null;
    }

    const config = ExtensionConfig.getInstance();
    const timeoutSec = config.getAutoResumeTimeoutSeconds();
    const activity = this.getRecentChatActivity(true);
    const maxAgeSec = Math.max(120, timeoutSec);

    if (!activity.isQuotaError || !activity.errorSignature) {
      return null;
    }

    // Measure error age from the actual ERROR_MESSAGE timestamp or transcript file mtime,
    // NOT from SQLite WAL mtime (Antigravity touches .db/.db-wal whenever the IDE opens/closes).
    const errorTimeMs = activity.errorTimestampMs || activity.transcriptMtimeMs || 0;
    const errorAgeSec = errorTimeMs > 0 ? Math.max(0, Math.round((Date.now() - errorTimeMs) / 1000)) : Infinity;
    if (errorAgeSec > maxAgeSec) {
      return null;
    }

    // Never react to an error recorded before this IDE session started or before the last auto-switch
    const minFreshTimeMs = Math.max(guard.getActivatedAt() - STARTUP_ERROR_SKEW_MS, guard.getLastRotationTime());
    if (errorTimeMs < minFreshTimeMs) {
      return null;
    }

    if (this.isErrorSignatureHandled(activity.errorSignature)) {
      return null;
    }
    Logger.getInstance().info(
      `[Smart Auto-Rotate] Fresh chat quota interruption detected: conv=${activity.conversationId || '-'}, model=${activity.activeModel || '-'}, errorAge=${errorAgeSec}s`
    );
    return activity;
  }

  /**
   * Selects the smartest healthy candidate with remaining quota for the target model.
   * Strictly excludes accounts on rotation cooldown so ping-pong loops are impossible.
   */
  findBestCandidate(
    allAccounts: Account[],
    currentEmail: string,
    targetModel?: string | null,
    excludedEmails?: Set<string>,
    respectCooldown: boolean = true
  ): Account | null {
    const baseCandidates = allAccounts.filter(
      a =>
        !isEmailMatch(a.email, currentEmail) &&
        !(excludedEmails && excludedEmails.has(a.email.toLowerCase())) &&
        a.status !== AccountStatus.DEPLETED &&
        a.status !== AccountStatus.TOKEN_EXPIRED &&
        a.status !== AccountStatus.SCOPE_MISSING &&
        a.status !== AccountStatus.ERROR &&
        a.status !== AccountStatus.INELIGIBLE
    );

    if (baseCandidates.length === 0) {
      return null;
    }

    // Strict anti-ping-pong: never fall back to recently rotated-out accounts
    const pool = respectCooldown
      ? baseCandidates.filter(a => !this.isOnCooldown(a.email, targetModel))
      : baseCandidates;
    if (pool.length === 0) {
      return null;
    }

    const scored = pool.map(acc => {
      let maxQuota = 0;
      let totalQuota = 0;
      for (const [k, v] of Object.entries(acc.balances || {})) {
        const lower = k.toLowerCase();
        if (lower.startsWith('chat') || lower.startsWith('tab') || lower.startsWith('tap')) {
          continue;
        }
        const val = typeof v === 'object' && v !== null && 'value' in v ? Number(v.value) : Number(v);
        if (!Number.isFinite(val)) {
          continue;
        }
        if (val > maxQuota) {
          maxQuota = val;
        }
        totalQuota += val;
      }
      const targetQuota = targetModel ? getModelBalanceValue(acc.balances, targetModel) : -1;
      const planWeight = getPlanSortWeight(acc.plan, acc.planLabel);
      return { account: acc, targetQuota, maxQuota, totalQuota, planWeight };
    });

    if (targetModel) {
      // Tier 1: explicitly known quota > 0 on the exact active/preferred model
      const positiveTarget = scored.filter(c => c.targetQuota > 0);
      if (positiveTarget.length > 0) {
        positiveTarget.sort((a, b) => {
          if (b.targetQuota !== a.targetQuota) {
            return b.targetQuota - a.targetQuota;
          }
          if (b.planWeight !== a.planWeight) {
            return b.planWeight - a.planWeight;
          }
          return b.totalQuota - a.totalQuota;
        });
        return positiveTarget[0].account;
      }

      // Tier 2: accounts whose balance map does not yet list targetModel (-1), but have general quota > 0
      const unknownTargetWithQuota = scored.filter(c => c.targetQuota === -1 && c.maxQuota > 0);
      if (unknownTargetWithQuota.length > 0) {
        unknownTargetWithQuota.sort((a, b) => {
          if (b.maxQuota !== a.maxQuota) {
            return b.maxQuota - a.maxQuota;
          }
          if (b.planWeight !== a.planWeight) {
            return b.planWeight - a.planWeight;
          }
          return b.totalQuota - a.totalQuota;
        });
        return unknownTargetWithQuota[0].account;
      }

      // All remaining candidates explicitly have 0% on the active chat model — refuse futile switch
      return null;
    }

    const withQuota = scored.filter(c => c.maxQuota > 0);
    if (withQuota.length === 0) {
      return null;
    }
    withQuota.sort((a, b) => {
      if (b.maxQuota !== a.maxQuota) {
        return b.maxQuota - a.maxQuota;
      }
      if (b.planWeight !== a.planWeight) {
        return b.planWeight - a.planWeight;
      }
      return b.totalQuota - a.totalQuota;
    });
    return withQuota[0].account;
  }
}
