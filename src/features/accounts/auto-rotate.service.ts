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
import { getModelBalanceValue, normalizeModelKey } from '../../core/utils/model.utils';
import { getPlanSortWeight } from '../../core/utils/plan.utils';
import { ChatResumeUtils, RecentChatActivityResult } from '../../core/utils/chat-resume.utils';
import { Logger } from '../../core/utils/logger';

const COOLDOWN_STATE_KEY = 'antigravityAccount.rotationCooldowns';
const HANDLED_ERROR_STATE_KEY = 'antigravityAccount.handledChatErrorSignatures';
const DEFAULT_COOLDOWN_MS = 10 * 60_000;
const MAX_HANDLED_SIGNATURES = 25;

export interface AutoRotationContext {
  targetModel?: string | null;
  conversationId?: string;
  forceChatResume?: boolean;
  triggerSource?: 'quota-poll' | 'transcript-error' | 'refresh';
}

interface RotationCooldownEntry {
  email: string;
  modelKey: string;
  until: number;
}

export class AutoRotateService {
  private static instance: AutoRotateService;
  private memoryHandledSignatures = new Set<string>();
  private lastChatProbeTime = 0;
  private cachedChatActivity: RecentChatActivityResult | null = null;

  private constructor() {}

  static getInstance(): AutoRotateService {
    if (!AutoRotateService.instance) {
      AutoRotateService.instance = new AutoRotateService();
    }
    return AutoRotateService.instance;
  }

  private getGlobalState() {
    try {
      return ExtensionConfig.getInstance().getContext().globalState;
    } catch {
      return null;
    }
  }

  private normalizeTargetModelKey(model?: string | null): string {
    if (!model) {
      return '*';
    }
    const normalized = normalizeModelKey(model).trim().toLowerCase();
    return normalized || model.trim().toLowerCase() || '*';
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

  private readActiveCooldowns(): RotationCooldownEntry[] {
    const state = this.getGlobalState();
    if (!state) {
      return [];
    }
    const now = Date.now();
    const raw = state.get<RotationCooldownEntry[]>(COOLDOWN_STATE_KEY, []);
    return Array.isArray(raw) ? raw.filter(e => e && typeof e.email === 'string' && e.until > now) : [];
  }

  async recordRotationOut(fromEmail: string, targetModel?: string | null, cooldownMs: number = DEFAULT_COOLDOWN_MS): Promise<void> {
    const state = this.getGlobalState();
    if (!state || !fromEmail) {
      return;
    }
    const modelKey = this.normalizeTargetModelKey(targetModel);
    const lowerEmail = fromEmail.trim().toLowerCase();
    const active = this.readActiveCooldowns().filter(
      e => !(e.email === lowerEmail && (e.modelKey === modelKey || e.modelKey === '*'))
    );
    active.push({ email: lowerEmail, modelKey, until: Date.now() + cooldownMs });
    await state.update(COOLDOWN_STATE_KEY, active);
  }

  isOnCooldown(email: string, targetModel?: string | null): boolean {
    const lowerEmail = email.trim().toLowerCase();
    const modelKey = this.normalizeTargetModelKey(targetModel);
    return this.readActiveCooldowns().some(
      e => e.email === lowerEmail && (e.modelKey === '*' || e.modelKey === modelKey)
    );
  }

  private readHandledSignatures(): string[] {
    const state = this.getGlobalState();
    const persisted = state ? state.get<string[]>(HANDLED_ERROR_STATE_KEY, []) : [];
    const merged = new Set<string>([...(Array.isArray(persisted) ? persisted : []), ...this.memoryHandledSignatures]);
    return [...merged];
  }

  isErrorSignatureHandled(signature?: string): boolean {
    if (!signature) {
      return false;
    }
    if (this.memoryHandledSignatures.has(signature)) {
      return true;
    }
    return this.readHandledSignatures().includes(signature);
  }

  async markErrorSignatureHandled(signature?: string): Promise<void> {
    if (!signature) {
      return;
    }
    this.memoryHandledSignatures.add(signature);
    const state = this.getGlobalState();
    if (!state) {
      return;
    }
    const list = this.readHandledSignatures().filter(s => s !== signature);
    list.push(signature);
    await state.update(HANDLED_ERROR_STATE_KEY, list.slice(-MAX_HANDLED_SIGNATURES));
  }

  /**
   * Detects a fresh, unhandled quota/capacity interruption in the live chat transcript or WAL.
   */
  detectLiveChatQuotaInterrupt(): RecentChatActivityResult | null {
    const config = ExtensionConfig.getInstance();
    const timeoutSec = config.getAutoResumeTimeoutSeconds();
    const activity = this.getRecentChatActivity(true);
    const maxAgeSec = Math.max(120, timeoutSec);

    if (!activity.isQuotaError || activity.elapsedSec > maxAgeSec) {
      return null;
    }
    if (activity.errorSignature && this.isErrorSignatureHandled(activity.errorSignature)) {
      return null;
    }
    Logger.getInstance().info(
      `[Smart Auto-Rotate] Fresh chat quota interruption detected: conv=${activity.conversationId || '-'}, model=${activity.activeModel || '-'}, age=${activity.elapsedSec}s`
    );
    return activity;
  }

  /**
   * Selects the smartest healthy candidate with remaining quota for the target model.
   * Avoids accounts on rotation cooldown and rejects accounts with 0% on the target model.
   */
  findBestCandidate(
    allAccounts: Account[],
    currentEmail: string,
    targetModel?: string | null,
    excludedEmails?: Set<string>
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

    // Prefer accounts not on cooldown; only fall back to cooled-down accounts if nothing else exists
    const freshCandidates = baseCandidates.filter(a => !this.isOnCooldown(a.email, targetModel));
    const pool = freshCandidates.length > 0 ? freshCandidates : baseCandidates;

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
