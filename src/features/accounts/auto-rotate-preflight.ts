/**
 * Auto-Rotate Candidate Pre-Flight Verifier
 *
 * Verifies a candidate account's LIVE quota via `fetchAvailableModels` BEFORE
 * closing and restarting Antigravity IDE. Prevents domino restart chains when
 * candidate accounts have stale cached balances or are also depleted/ineligible.
 */

import { Account, AccountPlan, AccountStatus, AccountTokens } from '../../core/domain/models/account.model';
import { IAccountRepository } from '../../core/domain/repositories/account.repository';
import { AuthService } from '../../infrastructure/auth/auth.service';
import { BalanceService } from '../../infrastructure/api/balance.service';
import { Logger } from '../../core/utils/logger';
import { AutoRotateService } from './auto-rotate.service';
import { AutoRotateGuardService } from './auto-rotate-guard.service';

const MAX_PREFLIGHT_CANDIDATES = 4;
const PREFLIGHT_STEP_DELAY_MS = 1200;

export interface PreflightDependencies {
  accountRepo: IAccountRepository;
  authService: AuthService;
  balanceService: BalanceService;
  isPermanentRevocation: (err: unknown) => boolean;
  determineStatus: (
    balanceInfo: {
      balances: Record<string, unknown>;
      hasError: boolean;
      status?: AccountStatus;
      isDepleted?: boolean;
      isAuthError?: boolean;
      isIneligible?: boolean;
    },
    preferredModel: string | null,
    tokens?: { scopes?: string[] } | null
  ) => Promise<AccountStatus>;
  getUsableQuota: (account: Account, targetModel?: string | null) => number;
  notifyChanged: () => void;
}

/**
 * Iterates through ranked candidates and returns the FIRST one whose live API
 * balance confirms usable quota > 0% on `effectiveModel`. Updates repository
 * state for any stale/depleted/expired/ineligible candidates encountered along
 * the way so Antigravity never restarts into a dead account.
 */
export async function selectVerifiedAutoRotateCandidate(
  deps: PreflightDependencies,
  depletedEmail: string,
  effectiveModel: string | null,
  preferredModel: string | null
): Promise<Account | null> {
  const logger = Logger.getInstance();
  const autoRotate = AutoRotateService.getInstance();
  const guard = AutoRotateGuardService.getInstance();
  const excluded = new Set<string>([depletedEmail.trim().toLowerCase()]);

  for (let probe = 0; probe < MAX_PREFLIGHT_CANDIDATES; probe++) {
    const allAccounts = await deps.accountRepo.getAllAccounts();
    const candidate = autoRotate.findBestCandidate(allAccounts, depletedEmail, effectiveModel, excluded);
    if (!candidate) {
      return null;
    }

    const email = candidate.email;
    excluded.add(email.toLowerCase());

    if (probe > 0) {
      await new Promise(resolve => setTimeout(resolve, PREFLIGHT_STEP_DELAY_MS));
    }

    logger.info(`[Auto-Switch Pre-Flight] Verifying live quota for candidate ${email} (model=${effectiveModel || 'all'})...`);

    const tokens = await resolveCandidateToken(deps, candidate);
    if (!tokens) {
      continue;
    }

    const balanceInfo = await deps.balanceService.getBalanceInfo(tokens.accessToken, {
      fast: true,
      projectId: candidate.projectId,
      probeModel: effectiveModel ?? undefined,
      currentPlan: candidate.plan,
      checkEligibility: true
    });

    if (balanceInfo.isRateLimited) {
      logger.warn(`[Auto-Switch Pre-Flight] Hit HTTP 429 verifying ${email}; aborting pre-flight to protect pool.`);
      return null;
    }

    if (balanceInfo.isIneligible) {
      logger.warn(`[Auto-Switch Pre-Flight] Candidate ${email} is INELIGIBLE; updating status and skipping.`);
      await deps.accountRepo.updateAccount(email, {
        status: AccountStatus.INELIGIBLE,
        ineligibleReason: balanceInfo.ineligibleReason,
        ineligibleUrl: balanceInfo.validationUrl,
        manualIneligible: false,
        lastRefreshedAt: new Date().toISOString()
      });
      deps.notifyChanged();
      continue;
    }

    if (balanceInfo.isAuthError) {
      logger.warn(`[Auto-Switch Pre-Flight] Candidate ${email} returned 401; marking TOKEN_EXPIRED and skipping.`);
      await deps.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
      deps.notifyChanged();
      continue;
    }

    if (balanceInfo.hasError || Object.keys(balanceInfo.balances || {}).length === 0) {
      logger.warn(`[Auto-Switch Pre-Flight] Could not verify live quota for ${email}; skipping unverified candidate.`);
      continue;
    }

    const newStatus = await deps.determineStatus(balanceInfo, preferredModel, tokens);
    await deps.accountRepo.updateAccount(email, {
      balances: balanceInfo.balances,
      plan: balanceInfo.plan !== AccountPlan.UNKNOWN ? balanceInfo.plan : candidate.plan,
      planLabel: balanceInfo.planLabel ?? candidate.planLabel,
      projectId: balanceInfo.projectId || candidate.projectId,
      status: newStatus,
      lastRefreshedAt: new Date().toISOString()
    });
    deps.notifyChanged();

    const updated = (await deps.accountRepo.getAccount(email)) || {
      ...candidate,
      balances: balanceInfo.balances,
      status: newStatus
    };

    const targetDepleted = autoRotate.isTargetModelDepleted(updated, effectiveModel);
    const usableQuota = deps.getUsableQuota(updated, effectiveModel);
    if (
      newStatus === AccountStatus.DEPLETED ||
      newStatus === AccountStatus.INELIGIBLE ||
      newStatus === AccountStatus.TOKEN_EXPIRED ||
      targetDepleted ||
      usableQuota <= 0
    ) {
      logger.info(
        `[Auto-Switch Pre-Flight] Candidate ${email} is also depleted (status=${newStatus}, quota=${usableQuota}%, model=${effectiveModel || 'all'}); skipping without restart.`
      );
      guard.recordCooldown(email, effectiveModel);
      continue;
    }

    logger.info(
      `[Auto-Switch Pre-Flight] Verified healthy candidate ${email} (quota=${usableQuota}%, model=${effectiveModel || 'all'}).`
    );
    return updated;
  }

  logger.warn('[Auto-Switch Pre-Flight] No verified candidate with remaining quota found within pre-flight limit.');
  return null;
}

async function resolveCandidateToken(
  deps: PreflightDependencies,
  candidate: Account
): Promise<AccountTokens | null> {
  const email = candidate.email;
  const stored = await deps.accountRepo.getTokens(email);
  if (!stored) {
    await deps.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
    deps.notifyChanged();
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (stored.accessToken && stored.expiresAt > nowSec + 120) {
    return stored;
  }

  if (!stored.refreshToken) {
    await deps.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
    deps.notifyChanged();
    return null;
  }

  try {
    const refreshed = await deps.authService.refreshAccessToken(stored.refreshToken);
    const merged: AccountTokens = {
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken || stored.refreshToken,
      expiresAt: nowSec + refreshed.expiresIn,
      scopes: refreshed.scopes?.length ? refreshed.scopes : stored.scopes
    };
    await deps.accountRepo.storeTokens(email, merged);
    return merged;
  } catch (err: unknown) {
    if (deps.isPermanentRevocation(err)) {
      await deps.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
      deps.notifyChanged();
    }
    Logger.getInstance().warn(`[Auto-Switch Pre-Flight] Token refresh failed for ${email}; skipping.`);
    return null;
  }
}
