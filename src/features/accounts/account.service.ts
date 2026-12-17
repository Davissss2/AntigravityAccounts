/**
 * Account Service (Use Cases / Logic)
 * 
 * Orchestrates the interactions between Auth, API, and DB services.
 * Implements the core workflows of the extension.
 */

import * as vscode from 'vscode';
import { AuthService, isPermanentTokenRevocation } from '../../infrastructure/auth/auth.service';
import { BalanceService } from '../../infrastructure/api/balance.service';
import { IAccountRepository } from '../../core/domain/repositories/account.repository';
import { StateDbService } from '../../infrastructure/storage/state-db.service';
import { Logger } from '../../core/utils/logger';
import { I18nService } from '../../i18n/i18n.service';
import { Account, AccountPlan, AccountStatus, AccountTokens } from '../../core/domain/models/account.model';
import { ExtensionConfig } from '../../core/config/extension.config';
import { generateDeviceProfile } from '../../core/domain/models/device-profile.model';
import { isEmailMatch } from '../../core/utils/account.utils';
import { getModelBalanceValue, getModelBalanceEntry } from '../../core/utils/model.utils';
import { ApiClient } from '../../core/network/api.client';
import { OAUTH, AUTH_PROVIDERS } from '../../core/constants/app.constants';
import { ChatResumeUtils, RecentChatActivityResult } from '../../core/utils/chat-resume.utils';
import { PathUtils } from '../../core/utils/path.utils';
import { AutoRotateService, AutoRotationContext } from './auto-rotate.service';
import { AutoRotateGuardService } from './auto-rotate-guard.service';
import { selectVerifiedAutoRotateCandidate } from './auto-rotate-preflight';

export class AccountService {
  private _onAccountsChanged = new vscode.EventEmitter<void>();
  public readonly onAccountsChanged = this._onAccountsChanged.event;

  /** Guard to prevent multiple simultaneous account switches */
  private _isSwitching: boolean = false;
  /** Timestamp of the current refresh cycle start, used to detect a dead lock */
  private _refreshStartedAt: number = 0;
  /** A refresh running for longer than this is considered dead and is released */
  private static readonly STALE_REFRESH_MS = 10 * 60_000;
  /** Timestamp of the last fast quota check for the active account */
  private _lastActiveQuotaCheckTime: number = 0;
  /** Anti-spam throttle for "no candidate available" warnings (key -> timestamp) */
  private _lastNoCandidateNoticeAt = new Map<string, number>();
  private static readonly NO_CANDIDATE_NOTICE_COOLDOWN_MS = 10 * 60_000;

  /** Manually fire the accounts changed event (e.g. after import) */
  public emitAccountsChanged(): void {
    this._onAccountsChanged.fire();
  }

  /** Cancel any scheduled queued refresh */
  public cancelQueue(): void {
    if (this._queuedTimeout) {
      clearTimeout(this._queuedTimeout);
      this._queuedTimeout = null;
      Logger.getInstance().info('Queued refresh cancelled.');
    }
  }

  /** Timestamp of the last successful refresh start (ms) */
  private _lastRefreshTime: number = 0;
  /** Minimum interval between global refreshes in milliseconds (60 seconds) */
  private static readonly REFRESH_COOLDOWN_MS = 60_000;
  /** Whether a refresh is currently in progress */
  private _isRefreshing: boolean = false;
  /** Timeout for automatic queued refresh */
  private _queuedTimeout: NodeJS.Timeout | null = null;
  /** Last email notified for native vs injected mismatch */
  private _lastNotifiedMismatchEmail: string | null = null;
  /**
   * Access-token owner cache (token tail -> Google account). Owners do not change for
   * the lifetime of a token, so caching keeps the identity guard cheap enough to run
   * on every refresh instead of only on account switches.
   */
  private _tokenOwnerCache = new Map<string, { owner: string; at: number }>();
  private static readonly TOKEN_OWNER_CACHE_MS = 30 * 60_000;
  /** Short-TTL cache & dedup for VS Code native auth session probes (prevents ~45s hangs) */
  private _nativeAuthCache: {
    value: {
      email: string;
      tokens: { accessToken: string; refreshToken: string; expiresAt: number };
      avatarUrl?: string;
      name?: string;
    } | null;
    at: number;
  } | null = null;
  private _nativeAuthPromise: Promise<{
    email: string;
    tokens: { accessToken: string; refreshToken: string; expiresAt: number };
    avatarUrl?: string;
    name?: string;
  } | null> | null = null;
  private static readonly NATIVE_AUTH_CACHE_MS = 30_000;

  constructor(
    private authService: AuthService,
    private balanceService: BalanceService,
    private accountRepo: IAccountRepository,
    private stateDbService: StateDbService
  ) { }

  private async determineAccountStatus(
    balanceInfo: { balances: Record<string, any>; hasError: boolean; status?: AccountStatus; isDepleted?: boolean; isAuthError?: boolean; isIneligible?: boolean },
    preferredModel: string | null,
    tokens?: { scopes?: string[] } | null
  ): Promise<AccountStatus> {
    const status = await this.determineQuotaStatus(balanceInfo, preferredModel);
    return this.applyScopeStatus(status, tokens);
  }

  private async determineQuotaStatus(
    balanceInfo: { balances: Record<string, any>; hasError: boolean; status?: AccountStatus; isDepleted?: boolean; isAuthError?: boolean; isIneligible?: boolean },
    preferredModel: string | null
  ): Promise<AccountStatus> {
    if (balanceInfo.status === AccountStatus.TOKEN_EXPIRED || balanceInfo.isAuthError) {
      return AccountStatus.TOKEN_EXPIRED;
    }
    if (balanceInfo.isIneligible || balanceInfo.status === AccountStatus.INELIGIBLE) {
      return AccountStatus.INELIGIBLE;
    }
    if (balanceInfo.isDepleted || balanceInfo.status === AccountStatus.DEPLETED) {
      return AccountStatus.DEPLETED;
    }
    if (balanceInfo.hasError) {
      return AccountStatus.ERROR;
    }

    const config = ExtensionConfig.getInstance();
    let isDepleted = false;
    let isLow = false;
    let totalCredits = 0;

    const primaryModelValues: number[] = [];
    for (const [k, rawV] of Object.entries(balanceInfo.balances)) {
      const lower = k.toLowerCase();
      // Filter out internal preview, tabs, chats
      if (lower.startsWith('chat') || lower.startsWith('tab') || lower.startsWith('tap')) {
        continue;
      }

      if (typeof rawV === 'object' && rawV !== null && 'value' in rawV) {
        primaryModelValues.push(rawV.value);
      } else {
        totalCredits += typeof rawV === 'number' ? rawV : Number(rawV);
      }
    }

    if (preferredModel) {
      const prefValue = getModelBalanceValue(balanceInfo.balances, preferredModel);
      if (prefValue === 0) {
        isDepleted = true;
      } else if (prefValue > 0 && prefValue < 20) {
        isLow = true;
      } else if (prefValue === -1) {
        const hasModelsWithQuota = primaryModelValues.some(val => val > 0);
        if (primaryModelValues.length > 0 && !hasModelsWithQuota && totalCredits <= 0) {
          isDepleted = true;
        } else if (totalCredits <= config.getLowCreditThreshold()) {
          isLow = true;
        }
      }
    } else {
      const hasModelsWithQuota = primaryModelValues.some(val => val > 0);
      if (primaryModelValues.length > 0 && !hasModelsWithQuota && totalCredits <= 0) {
        isDepleted = true;
      } else if (totalCredits <= config.getLowCreditThreshold()) {
        isLow = true;
      }
    }

    if (isDepleted) return AccountStatus.DEPLETED;
    if (isLow) return AccountStatus.LOW_BALANCE;
    return AccountStatus.ACTIVE;
  }

  /**
   * Whether a token set carries the scope the Antigravity agent requires.
   * `null` means the granted scopes were never observed, which must not be
   * reported as a failure.
   */
  private tokenHasAicodeScope(tokens?: { scopes?: string[] } | null): boolean | null {
    if (!tokens?.scopes || tokens.scopes.length === 0) return null;
    return tokens.scopes.some(scope =>
      scope === OAUTH.AICODE_SCOPE || scope.endsWith('/auth/aicode')
    );
  }

  /**
   * Consumer accounts use standard Cloud Code scopes without explicit /auth/aicode.
   * Do not downgrade active or usable accounts to SCOPE_MISSING based solely on scope list.
   */
  private applyScopeStatus(
    status: AccountStatus,
    tokens?: { scopes?: string[] } | null
  ): AccountStatus {
    return status;
  }

  private buildIneligibleStatusFields(
    account: Account | null | undefined,
    computedStatus: AccountStatus,
    balanceInfo: { isIneligible?: boolean; ineligibleReason?: string; validationUrl?: string }
  ): Pick<Account, 'status' | 'ineligibleReason' | 'ineligibleUrl' | 'manualIneligible'> {
    if (balanceInfo.isIneligible || computedStatus === AccountStatus.INELIGIBLE) {
      return {
        status: AccountStatus.INELIGIBLE,
        ineligibleReason: balanceInfo.ineligibleReason || account?.ineligibleReason,
        ineligibleUrl: balanceInfo.validationUrl || account?.ineligibleUrl,
        manualIneligible: false
      };
    }
    if (account?.manualIneligible) {
      return {
        status: AccountStatus.INELIGIBLE,
        ineligibleReason: account.ineligibleReason,
        ineligibleUrl: account.ineligibleUrl,
        manualIneligible: true
      };
    }
    return {
      status: computedStatus,
      ineligibleReason: undefined,
      ineligibleUrl: undefined,
      manualIneligible: false
    };
  }

  /**
   * Manually quarantine or restore an account's Ineligible tag.
   * Keeps the account stored so the user can re-check it later when Google unblocks it.
   */
  async setManualIneligible(email: string, markIneligible: boolean): Promise<void> {
    const account = await this.accountRepo.getAccount(email);
    if (!account) return;
    if (markIneligible) {
      await this.accountRepo.updateAccount(email, {
        status: AccountStatus.INELIGIBLE,
        manualIneligible: true
      });
    } else {
      await this.accountRepo.updateAccount(email, {
        status: AccountStatus.ACTIVE,
        manualIneligible: false,
        ineligibleReason: undefined,
        ineligibleUrl: undefined
      });
    }
    this._onAccountsChanged.fire();
  }

  /**
   * Learns the scopes of a token set stored before they were persisted, then
   * stores them so the check stays free on later refreshes. Best effort: an
   * offline or expired token leaves the scopes unknown instead of guessing.
   */
  private async ensureTokenScopes(
    email: string,
    tokens?: AccountTokens | null
  ): Promise<void> {
    if (!tokens?.accessToken || tokens.scopes?.length) return;
    const scopes = await this.authService.fetchGrantedScopes(tokens.accessToken);
    if (!scopes?.length) return;
    tokens.scopes = scopes;
    await this.accountRepo.storeTokens(email, tokens);
  }

  /**
   * Workflow: Add a new Google account
   * Authenticates, fetches initial balance (fails gracefully), and saves locally.
   */
  async addAccountWorkflow(): Promise<void> {
    const i18n = I18nService.getInstance();

    try {
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: i18n.t('auth.signingIn'),
        cancellable: false
      }, async (progress) => {

        // 1. Authenticate via Browser
        const { tokens, profile } = await this.authService.login();

        progress.report({ message: i18n.t('common.loading') });

        // 2. Fetch Initial Balance (Decision 1: Fails gracefully)
        const balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken);

        // 3. Save core account data and secure tokens
        const expiresAt = Math.floor(Date.now() / 1000) + tokens.expiresIn;
        await this.accountRepo.saveAccount({
          email: profile.email,
          name: profile.name,
          avatarUrl: profile.picture,
          projectId: balanceInfo.projectId,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: expiresAt
        });

        // Determine status based on config thresholds
        const preferredModel = await this.accountRepo.getPreferredModel();
        const finalStatus = await this.determineAccountStatus(balanceInfo, preferredModel, tokens);

        // 4. Update dynamic properties (balances, plan)
        await this.accountRepo.updateAccount(profile.email, {
          balances: balanceInfo.balances,
          plan: balanceInfo.plan,
          planLabel: balanceInfo.planLabel,
          status: finalStatus,
          lastRefreshedAt: new Date().toISOString()
        });

        // 5. Generate unique Device Profile for this account
        progress.report({ message: i18n.t('service.generatingDeviceProfile') });
        const existingProfile = await this.accountRepo.getDeviceProfile(profile.email);
        if (!existingProfile) {
          const deviceProfile = generateDeviceProfile();
          await this.accountRepo.storeDeviceProfile(profile.email, deviceProfile);
          Logger.getInstance().info(`Generated new device profile for ${profile.email}`);
        }

        // 6. Notify User
        if (balanceInfo.hasError) {
          vscode.window.showWarningMessage(i18n.t('service.accountAddedErrorBalance', { email: profile.email }));
        } else {
          const formattedBalances = Object.entries(balanceInfo.balances).map(([k, v]) => `${k}: ${v}`).join(' | ');
          vscode.window.showInformationMessage(i18n.t('service.accountAddedSuccess', { email: profile.email, balances: formattedBalances }));
        }

        this._onAccountsChanged.fire();
      });
    } catch (error: any) {
      Logger.getInstance().error('Add account workflow failed', error);
      vscode.window.showErrorMessage(i18n.t('service.accountAddError', { error: error.message }));
    }
  }

  /**
   * Workflow: Switch active account
   * Validates/refreshes token, injects into SQLite, and marks active.
   */
  async switchAccountWorkflow(
    email: string,
    options?: { skipPrompt?: boolean; reason?: 'depleted' | 'manual'; conversationId?: string; forceChatResume?: boolean }
  ): Promise<'success' | 'cancelled' | 'error'> {
    const account = await this.accountRepo.getAccount(email);
    if (!account) return 'error';

    const i18n = I18nService.getInstance();

    let tokens = await this.accountRepo.getTokens(email);
    if (!tokens) {
      const i18nError = I18nService.getInstance();
      await this.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
      this._onAccountsChanged.fire();
      const actionSignIn = i18nError.t('accounts.reAuthenticate');
      vscode.window.showWarningMessage(
        `${i18nError.t('accounts.expiredBanner')} (${email})`,
        actionSignIn
      ).then(choice => {
        if (choice === actionSignIn) {
          this.reAuthenticateWorkflow(email);
        }
      });
      return 'error';
    }

    // Decision 2: Pre-emptive Token Refresh
    // ALWAYS refresh before injection if refreshToken exists to ensure 100% valid token in gemini:antigravity and state.vscdb
    const now = Math.floor(Date.now() / 1000);
    if (tokens.refreshToken) {
      Logger.getInstance().info(`Refreshing fresh token for ${email} before switching...`);
      try {
        const newTokens = await this.authService.refreshAccessToken(tokens.refreshToken);
        const refreshedTokens = {
          accessToken: newTokens.accessToken,
          refreshToken: newTokens.refreshToken || tokens.refreshToken,
          expiresAt: now + newTokens.expiresIn,
          scopes: newTokens.scopes
        };
        const refreshedOwner = await this.resolveTokenOwner(refreshedTokens.accessToken);
        if (refreshedOwner && !isEmailMatch(refreshedOwner, email)) {
          Logger.getInstance().warn(
            `Refreshed token for ${email} belongs to ${refreshedOwner}; not storing it.`
          );
        } else {
          tokens = refreshedTokens;
          await this.accountRepo.storeTokens(email, tokens);
        }
        Logger.getInstance().info(`Token refreshed successfully for ${email}`);
      } catch (e: any) {
        Logger.getInstance().error(`Failed to refresh token for ${email}`, e);
        const i18n = I18nService.getInstance();
        if (isPermanentTokenRevocation(e)) {
          await this.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
          this._onAccountsChanged.fire();
          const actionSignIn = i18n.t('accounts.reAuthenticate');
          vscode.window.showErrorMessage(
            i18n.t('service.sessionExpiredFailed', { email }),
            actionSignIn
          ).then(choice => {
            if (choice === actionSignIn) {
              this.reAuthenticateWorkflow(email);
            }
          });
        } else {
          vscode.window.showErrorMessage(i18n.t('service.switchFailed', { email }));
        }
        return 'error';
      }
    } else if (tokens.expiresAt <= now) {
      // Access token expired and no refresh token is stored yet
      const i18n = I18nService.getInstance();
      await this.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
      this._onAccountsChanged.fire();
      const actionSignIn = i18n.t('accounts.reAuthenticate');
      vscode.window.showErrorMessage(
        i18n.t('service.sessionExpiredFailed', { email }),
        actionSignIn
      ).then(choice => {
        if (choice === actionSignIn) {
          this.reAuthenticateWorkflow(email);
        }
      });
      return 'error';
    }

    // Ensure device profile exists (generate if missing — for accounts added before this feature)
    let deviceProfile = await this.accountRepo.getDeviceProfile(email);
    if (!deviceProfile) {
      Logger.getInstance().info(`No device profile found for ${email}. Generating one now...`);
      deviceProfile = generateDeviceProfile();
      await this.accountRepo.storeDeviceProfile(email, deviceProfile);
    } else if (!deviceProfile.firstSessionDate) {
      // Backward compatibility: older profiles lack firstSessionDate.
      // Generate only the missing field; keep all other IDs stable.
      const { generatePlausibleFirstSessionDate } = await import('../../core/domain/models/device-profile.model');
      deviceProfile.firstSessionDate = generatePlausibleFirstSessionDate();
      await this.accountRepo.storeDeviceProfile(email, deviceProfile);
      Logger.getInstance().info(`Migrated device profile for ${email}: added firstSessionDate.`);
    }

    // Identity guard: never inject a token that belongs to a different account.
    // A mismatched pair (userStatus = A, oauthToken = B) makes the IDE authenticate as
    // B while the panel shows A, so the card reports B's quota and the chat fails with
    // "quota reached" for no visible reason. Credentials are healed in place when the
    // refresh token is still valid; otherwise the card is marked as expired.
    const verifiedTokens = await this.ensureCredentialsBelongTo(email, tokens);
    if (!verifiedTokens) {
      const i18n = I18nService.getInstance();
      const actionSignIn = i18n.t('accounts.reAuthenticate');
      vscode.window.showErrorMessage(
        `${i18n.t('accounts.expiredBanner')} (${email})`,
        actionSignIn
      ).then(choice => {
        if (choice === actionSignIn) {
          this.reAuthenticateWorkflow(email);
        }
      });
      this._onAccountsChanged.fire();
      return 'error';
    }
    tokens = verifiedTokens;

    // Pre-switch diagnostics: resolve scopes + loadCodeAssist context in parallel without adding noticeable delay
    const [, ctxOutcome] = await Promise.allSettled([
      this.ensureTokenScopes(email, tokens),
      this.balanceService.resolveAccountContext(tokens.accessToken)
    ]);
    const hasAicode = this.tokenHasAicodeScope(tokens);
    Logger.getInstance().info(
      `[Switch Pre-Check] ${email} | hasAicodeScope=${String(hasAicode)} | scopes=${(tokens.scopes || []).length}`
    );
    if (ctxOutcome.status === 'fulfilled' && ctxOutcome.value) {
      const ctx = ctxOutcome.value;
      const metaUpdates: Partial<Account> = {};
      if (ctx.plan && ctx.plan !== AccountPlan.UNKNOWN && ctx.plan !== account.plan) {
        metaUpdates.plan = ctx.plan;
        metaUpdates.planLabel = ctx.planLabel;
      }
      if (ctx.projectId && ctx.projectId !== account.projectId) {
        metaUpdates.projectId = ctx.projectId;
        account.projectId = ctx.projectId;
      }
      if (Object.keys(metaUpdates).length > 0) {
        await this.accountRepo.updateAccount(email, metaUpdates);
      }
      if (ctx.ineligibleReason) {
        Logger.getInstance().warn(`[Switch Pre-Check] ${email} rejected by loadCodeAssist: ${ctx.ineligibleReason}`);
        await this.accountRepo.updateAccount(email, {
          status: AccountStatus.INELIGIBLE,
          ineligibleReason: ctx.ineligibleReason,
          ineligibleUrl: ctx.validationUrl,
          manualIneligible: false
        });
        this._onAccountsChanged.fire();

        const i18n = I18nService.getInstance();
        const actionSignIn = i18n.t('accounts.reAuthenticate');
        const actionVerify = i18n.t('accounts.verifyAccount');
        const actions = ctx.validationUrl ? [actionVerify, actionSignIn] : [actionSignIn];
        vscode.window.showWarningMessage(
          `${email}: ${ctx.ineligibleReason}`,
          ...actions
        ).then(choice => {
          if (choice === actionVerify && ctx.validationUrl) {
            vscode.env.openExternal(vscode.Uri.parse(ctx.validationUrl));
          } else if (choice === actionSignIn) {
            this.reAuthenticateWorkflow(email);
          }
        });
        return 'error';
      } else if (account.status === AccountStatus.INELIGIBLE && !account.manualIneligible) {
        await this.accountRepo.updateAccount(email, {
          status: AccountStatus.ACTIVE,
          ineligibleReason: undefined,
          ineligibleUrl: undefined,
          manualIneligible: false
        });
      }
    }

    // If the switch was initiated manually, set a hold so auto-rotation won't revert it
    const isManual = !options?.reason || options.reason === 'manual';
    if (isManual) {
      await ExtensionConfig.getInstance().setManualSwitchHold({
        email: email.toLowerCase(),
        until: Date.now() + 15 * 60 * 1000 // 15 minutes hold
      });
    }

    // Inject into Database (tokens + device profile + telemetry)
    const result = await this.stateDbService.injectAccountState(
      account,
      tokens,
      deviceProfile,
      options?.skipPrompt,
      options?.reason ?? 'manual',
      options?.reason === 'depleted'
        ? { conversationId: options?.conversationId, forceChatResume: options?.forceChatResume }
        : undefined
    );

    if (result === 'success') {
      if (isManual) {
        AutoRotateGuardService.getInstance().resetCircuitBreaker();
      }
      try {
        await this.accountRepo.setActiveAccountEmail(email.toLowerCase());
      } catch { }
      this._onAccountsChanged.fire();
      // NOTE: Window reload is handled by StateDbService if user consents
      return 'success';
    } else {
      if (isManual) {
        await ExtensionConfig.getInstance().clearManualSwitchHold();
      }
      if (result === 'cancelled') {
        return 'cancelled';
      } else {
        const i18n = I18nService.getInstance();
        vscode.window.showErrorMessage(i18n.t('service.switchFailed', { email }));
        return 'error';
      }
    }
  }

  /**
   * Get the currently active account email directly from Antigravity's state database or live session.
   * Prioritizes state.vscdb (UnifiedStateSync, authoritative source in Antigravity 1.107+) before native auth fallback.
   */
  async getActiveAntigravityEmail(): Promise<string | null | undefined> {
    try {
      // 1. AUTHORITATIVE SOURCE: Read state.vscdb (UnifiedStateSync)
      try {
        const dbEmail = await Promise.race([
          this.stateDbService.readCurrentEmailFromDb(),
          new Promise<undefined>(r => setTimeout(() => r(undefined), 2500))
        ]);
        if (dbEmail) {
          return dbEmail.toLowerCase();
        }
      } catch (err) {
        Logger.getInstance().debug('Failed to read email from state.vscdb', err);
      }

      // 2. FALLBACK: Live native auth session (antigravity_auth / google) only if DB is empty
      try {
        const nativeEmail = await Promise.race([
          this.getNativeAuthEmail(),
          new Promise<undefined>(r => setTimeout(() => r(undefined), 2000))
        ]);
        if (nativeEmail) {
          return nativeEmail.toLowerCase();
        }
      } catch (err) {
        Logger.getInstance().debug('Failed to get live native auth email', err);
      }

      // 3. PERSISTENCE FALLBACK: If repository has an active account recorded, preserve it
      // so temporary startup delays never wipe out the active account pin
      try {
        const repoActive = await this.accountRepo.getActiveAccountEmail();
        if (repoActive) {
          return repoActive.toLowerCase();
        }
      } catch { }

      return null;
    } catch (error) {
      Logger.getInstance().error('Failed to read active account from Antigravity', error);
      return undefined;
    }
  }

  /**
   * Get the active account's tokens directly from Antigravity's state database.
   */
  async getActiveAntigravityTokens(): Promise<{ accessToken: string; refreshToken: string; expiresAt: number } | null> {
    try {
      const activeInfo = await this.getActiveAntigravityAccountInfo();
      if (activeInfo?.tokens) {
        return activeInfo.tokens;
      }
      return await this.stateDbService.readActiveTokensFromDb();
    } catch (error) {
      Logger.getInstance().error('Failed to read active tokens from Antigravity', error);
      return null;
    }
  }

  /**
   * Get the active account's email and tokens from live IDE session or Antigravity's state database.
   * Prioritizes live in-memory native auth session to guarantee valid, non-expired tokens.
   */
  async getActiveAntigravityAccountInfo(): Promise<{ email: string | null; tokens: { accessToken: string; refreshToken: string; expiresAt: number } | null; avatarUrl?: string | null } | null> {
    try {
      // 1. AUTHORITATIVE SOURCE: state.vscdb (UnifiedStateSync, Antigravity 1.107+)
      const dbInfo = await this.stateDbService.readActiveAccountInfoFromDb().catch(() => null);
      if (dbInfo?.email) {
        const dbTokens = dbInfo.tokens;
        const needsFreshTokens = !dbTokens?.accessToken
          || dbTokens.expiresAt < (Math.floor(Date.now() / 1000) + 120);

        // Querying the native provider costs up to 8 sequential getSession() calls and
        // used to block every refresh for ~45s. Only ask for it when the persisted
        // token is actually missing or about to expire, and never block on it.
        if (needsFreshTokens) {
          try {
            const nativeSession = await Promise.race([
              this.getNativeAuthSession(),
              new Promise<null>(resolve => setTimeout(() => resolve(null), 1500))
            ]);
            if (nativeSession?.tokens?.accessToken && nativeSession.email
              && isEmailMatch(nativeSession.email, dbInfo.email)) {
              return {
                email: dbInfo.email,
                tokens: nativeSession.tokens,
                avatarUrl: nativeSession.avatarUrl ?? dbInfo.avatarUrl
              };
            }
          } catch { /* keep database data */ }
        }
        return dbInfo;
      }

      // 2. FALLBACK: live native auth session when the database has no session yet
      const nativeSession = await this.getNativeAuthSession();
      if (nativeSession && nativeSession.tokens?.accessToken) {
        return {
          email: nativeSession.email,
          tokens: nativeSession.tokens,
          avatarUrl: nativeSession.avatarUrl
        };
      }

      return null;
    } catch (error) {
      Logger.getInstance().error('Failed to read active account info from Antigravity', error);
      return null;
    }
  }

  /**
   * Retrieves the live authentication session (email, tokens, profile) from VS Code / Antigravity IDE.
   * Checks Antigravity native auth ('antigravity_auth') and standard ('google').
   */
  async getNativeAuthSession(): Promise<{
    email: string;
    tokens: { accessToken: string; refreshToken: string; expiresAt: number };
    avatarUrl?: string;
    name?: string;
  } | null> {
    if (this._nativeAuthCache && (Date.now() - this._nativeAuthCache.at) < AccountService.NATIVE_AUTH_CACHE_MS) {
      return this._nativeAuthCache.value;
    }
    if (this._nativeAuthPromise) {
      return this._nativeAuthPromise;
    }
    this._nativeAuthPromise = this._fetchNativeAuthSessionBounded()
      .then(result => {
        this._nativeAuthCache = { value: result, at: Date.now() };
        return result;
      })
      .finally(() => {
        this._nativeAuthPromise = null;
      });
    return this._nativeAuthPromise;
  }

  private async _fetchNativeAuthSessionBounded(): Promise<{
    email: string;
    tokens: { accessToken: string; refreshToken: string; expiresAt: number };
    avatarUrl?: string;
    name?: string;
  } | null> {
    const withTimeout = <T>(p: Thenable<T> | Promise<T>, ms: number): Promise<T | undefined> =>
      Promise.race([
        Promise.resolve(p),
        new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), ms))
      ]);

    try {
      const providers = AUTH_PROVIDERS;
      const scopesOptions = [
        [],
        ['https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile'],
        ['https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile'],
        ['email', 'profile']
      ];

      for (const providerId of providers) {
        let session: vscode.AuthenticationSession | undefined;

        for (const scopes of scopesOptions) {
          try {
            session = await withTimeout(vscode.authentication.getSession(providerId, scopes, { silent: true }), 800);
            if (session?.accessToken) break;
          } catch { }
        }

        if (!session?.accessToken && typeof (vscode.authentication as any).getAccounts === 'function') {
          try {
            const accounts = await withTimeout<any[]>((vscode.authentication as any).getAccounts(providerId), 800);
            if (accounts && accounts.length > 0) {
              for (const scopes of scopesOptions) {
                try {
                  session = await withTimeout(vscode.authentication.getSession(providerId, scopes, {
                    silent: true,
                    account: accounts[0]
                  }), 800);
                  if (session?.accessToken) break;
                } catch { }
              }
            }
          } catch { }
        }

        if (session && session.accessToken) {
          let email: string | undefined;
          let name: string = session.account?.label || 'User';
          let avatarUrl: string | undefined;

          // Instant in-memory label resolution (0ms, avoids blocking network fetch)
          if (session.account?.label) {
            const raw = session.account.label.trim().toLowerCase();
            const cleaned = raw.replace(/\s*\(.*?\)\s*/g, '').trim();
            if (cleaned.includes('@')) {
              email = cleaned;
            } else if (cleaned.length > 0) {
              email = `${cleaned}@gmail.com`;
            }
          }

          // Only if email cannot be resolved from label, attempt userinfo with short 800ms timeout
          if (!email) {
            try {
              const userInfo = await ApiClient.request<{ email?: string; name?: string; picture?: string }>(
                OAUTH.USERINFO_URL,
                { accessToken: session.accessToken, timeoutMs: 800 }
              );
              if (userInfo?.email) email = userInfo.email.trim().toLowerCase();
              if (userInfo?.name) name = userInfo.name;
              if (userInfo?.picture) avatarUrl = userInfo.picture;
            } catch (e) {
              Logger.getInstance().debug(`[Native Auth] Google userinfo fetch failed for provider ${providerId}`, e);
            }
          }

          if (email && email.includes('@')) {
            let refreshToken = (session as any).refreshToken || '';
            if (!refreshToken) {
              try {
                const dbInfo = await this.stateDbService.readActiveAccountInfoFromDb();
                if (dbInfo?.email && isEmailMatch(dbInfo.email, email) && dbInfo.tokens?.refreshToken) {
                  refreshToken = dbInfo.tokens.refreshToken;
                }
              } catch { }
            }

            const expiresAt = Math.floor(Date.now() / 1000) + 3600;
            return {
              email,
              name,
              avatarUrl,
              tokens: {
                accessToken: session.accessToken,
                refreshToken,
                expiresAt
              }
            };
          }
        }
      }
      return null;
    } catch (err) {
      Logger.getInstance().debug('[Native Auth] Failed to query native auth session', err);
      return null;
    }
  }

  /**
   * Retrieves the email address of the active Google / Antigravity authentication session in the IDE.
   */
  async getNativeAuthEmail(): Promise<string | null> {
    try {
      const session = await this.getNativeAuthSession();
      return session?.email || null;
    } catch {
      return null;
    }
  }

  /**
   * Automatically captures and registers the active Antigravity account from state.vscdb
   * if the user logged in directly through Antigravity IDE without adding it manually.
   */
  async syncActiveAccountFromDb(forceRefresh: boolean = false): Promise<Account | null> {
    try {
      const activeInfo = await this.getActiveAntigravityAccountInfo();
      if (!activeInfo?.email) {
        return null;
      }

      const email = activeInfo.email?.trim().toLowerCase();
      if (!email || !email.includes('@') || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        Logger.getInstance().debug(`[Auto-Capture] Ignored non-email identifier from IDE: '${activeInfo.email}'`);
        return null;
      }
      let account = await this.accountRepo.getAccount(email);

      // Check if account is not registered yet
      if (!account) {
        const config = ExtensionConfig.getInstance();
        if (!config.isAutoCaptureAccountsEnabled()) {
          Logger.getInstance().debug(`[Auto-Capture] Skipped saving unregistered account ${email} (autoCaptureAccounts is disabled)`);
          return null;
        }

        Logger.getInstance().info(`[Auto-Capture] Detected new account logged into Antigravity IDE: ${email}`);

        let name = email.split('@')[0];
        let avatarUrl = (activeInfo as any).avatarUrl || undefined;

        if (activeInfo.tokens?.accessToken) {
          try {
            const userInfo = await ApiClient.request<{ name?: string; picture?: string }>(
              OAUTH.USERINFO_URL,
              { accessToken: activeInfo.tokens.accessToken, timeoutMs: 4000 }
            );
            if (userInfo.name) name = userInfo.name;
            if (userInfo.picture) avatarUrl = userInfo.picture;
          } catch (uiErr) {
            Logger.getInstance().debug(`[Auto-Capture] Could not fetch userinfo for ${email}, using defaults.`);
          }
        }

        const expiresAt = activeInfo.tokens?.expiresAt || (Math.floor(Date.now() / 1000) + 3600);
        const accessToken = activeInfo.tokens?.accessToken || '';
        const refreshToken = activeInfo.tokens?.refreshToken || '';

        // Save core account
        await this.accountRepo.saveAccount({
          email,
          name,
          avatarUrl,
          accessToken,
          refreshToken,
          expiresAt
        });

        // Generate and save unique device profile
        const existingProfile = await this.accountRepo.getDeviceProfile(email);
        if (!existingProfile) {
          const deviceProfile = generateDeviceProfile();
          await this.accountRepo.storeDeviceProfile(email, deviceProfile);
          Logger.getInstance().info(`[Auto-Capture] Generated device profile for ${email}`);
        }

        // Fetch initial balances immediately
        if (accessToken) {
          try {
            const balanceInfo = await this.balanceService.getBalanceInfo(accessToken);
            const preferredModel = await this.accountRepo.getPreferredModel();
            const savedTokens = await this.accountRepo.getTokens(email);
            await this.ensureTokenScopes(email, savedTokens);
            const status = await this.determineAccountStatus(balanceInfo, preferredModel, savedTokens);
            await this.accountRepo.updateAccount(email, {
              balances: balanceInfo.balances,
              plan: balanceInfo.plan,
              planLabel: balanceInfo.planLabel,
              projectId: balanceInfo.projectId,
              status,
              lastRefreshedAt: new Date().toISOString()
            });
          } catch (balErr) {
            Logger.getInstance().warn(`[Auto-Capture] Failed to fetch initial balance for ${email}`, balErr);
          }
        }

        account = await this.accountRepo.getAccount(email);
        this._onAccountsChanged.fire();

        if (config.isNotificationsEnabled()) {
          const i18n = I18nService.getInstance();
          vscode.window.showInformationMessage(
            i18n.t('service.autoCapturedAccount', { email })
          );
        }

        return account;
      } else {
        // Account exists: keep tokens in sync if newer
        if (activeInfo.tokens) {
          const storedTokens = await this.accountRepo.getTokens(email);
          if (!storedTokens || storedTokens.accessToken !== activeInfo.tokens.accessToken || storedTokens.refreshToken !== activeInfo.tokens.refreshToken) {
            await this.accountRepo.storeTokens(email, activeInfo.tokens);
            Logger.getInstance().info(`[Auto-Capture] Synchronized updated tokens for active account ${email}`);
          }
        }

        // If it was expired, errored or scope-blocked, mark active again once the
        // stored token proves it carries the agent scope. A live IDE session is
        // exactly how an account healed outside the panel becomes usable again.
        if (
          account.status === AccountStatus.TOKEN_EXPIRED
          || account.status === AccountStatus.ERROR
          || account.status === AccountStatus.SCOPE_MISSING
        ) {
          const storedTokens = await this.accountRepo.getTokens(email);
          await this.ensureTokenScopes(email, storedTokens);
          await this.accountRepo.updateAccount(email, {
            status: this.applyScopeStatus(AccountStatus.ACTIVE, storedTokens)
          });
          this._onAccountsChanged.fire();
        }

        if (forceRefresh) {
          await this.refreshActiveAccountFast(true);
        }

        return account;
      }
    } catch (err) {
      Logger.getInstance().error('Error during syncActiveAccountFromDb', err);
      return null;
    }
  }

  /**
   * Reconciles accounts between SecretStorage and the accounts repository.
   * If any accounts exist in SecretStorage with valid tokens but are missing from
   * the repository list, restores them, generates device profiles, and fetches their initial balance.
   */
  async reconcileOrphanedSecretAccounts(): Promise<Account[]> {
    try {
      const secretEmails = await this.stateDbService.findSecretAccountEmails();
      if (!secretEmails.length) return [];

      const restored: Account[] = [];
      for (const email of secretEmails) {
        const existing = await this.accountRepo.getAccount(email);
        if (existing) continue;

        // Account has credentials in SecretStorage but is missing from repository list
        const tokens = await this.accountRepo.getTokens(email);
        if (!tokens || !tokens.refreshToken) continue;

        Logger.getInstance().info(`[Reconcile] Restoring orphaned account found in SecretStorage: ${email}`);

        let name = email.split('@')[0];
        name = name.charAt(0).toUpperCase() + name.slice(1);
        let avatarUrl: string | undefined;

        // Try to fetch user info with access token if available
        if (tokens.accessToken) {
          try {
            const userInfo = await ApiClient.request<{ name?: string; picture?: string }>(
              OAUTH.USERINFO_URL,
              { accessToken: tokens.accessToken, timeoutMs: 3000 }
            );
            if (userInfo.name) name = userInfo.name;
            if (userInfo.picture) avatarUrl = userInfo.picture;
          } catch { /* use defaults */ }
        }

        await this.accountRepo.saveAccount({
          email,
          name,
          avatarUrl,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt || (Math.floor(Date.now() / 1000) + 3600)
        });

        // Ensure device profile exists
        const deviceProfile = await this.accountRepo.getDeviceProfile(email);
        if (!deviceProfile) {
          await this.accountRepo.storeDeviceProfile(email, generateDeviceProfile());
        }

        // Fetch balance
        if (tokens.accessToken) {
          try {
            const balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken);
            const preferredModel = await this.accountRepo.getPreferredModel();
            const savedTokens = await this.accountRepo.getTokens(email);
            await this.ensureTokenScopes(email, savedTokens);
            const status = await this.determineAccountStatus(balanceInfo, preferredModel, savedTokens);
            await this.accountRepo.updateAccount(email, {
              balances: balanceInfo.balances,
              plan: balanceInfo.plan,
              planLabel: balanceInfo.planLabel,
              projectId: balanceInfo.projectId,
              status,
              lastRefreshedAt: new Date().toISOString()
            });
          } catch (balErr) {
            Logger.getInstance().warn(`[Reconcile] Failed balance fetch for restored account ${email}`);
          }
        }

        const reloaded = await this.accountRepo.getAccount(email);
        if (reloaded) restored.push(reloaded);
      }

      if (restored.length > 0) {
        Logger.getInstance().info(`[Reconcile] Successfully restored ${restored.length} account(s) from SecretStorage!`);
        this._onAccountsChanged.fire();
      }

      return restored;
    } catch (err) {
      Logger.getInstance().error('Error reconciling orphaned accounts from SecretStorage', err);
      return [];
    }
  }

  /**
   * Scans VS Code's authentication sessions for any Google/Antigravity accounts that are logged in
   * and auto-captures them into the extension repository if enabled.
   */
  async syncFromAuthenticationSessions(targetProviderId?: string): Promise<void> {
    try {
      const config = ExtensionConfig.getInstance();
      if (!config.isAutoCaptureAccountsEnabled()) return;

      const providerCandidates = targetProviderId
        ? Array.from(new Set([targetProviderId, ...AUTH_PROVIDERS]))
        : Array.from(AUTH_PROVIDERS);

      const scopesOptions = [
        [],
        ['https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile'],
        ['https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile'],
        ['email', 'profile']
      ];

      for (const providerId of providerCandidates) {
        try {
          let accounts: readonly vscode.AuthenticationSessionAccountInformation[] = [];
          if (typeof (vscode.authentication as any).getAccounts === 'function') {
            try {
              accounts = await (vscode.authentication as any).getAccounts(providerId);
            } catch { }
          }

          // Also check default session without account specified
          const sessionsToProcess: vscode.AuthenticationSession[] = [];
          for (const scopes of scopesOptions) {
            try {
              const defaultSession = await vscode.authentication.getSession(providerId, scopes, { silent: true });
              if (defaultSession?.accessToken) {
                sessionsToProcess.push(defaultSession);
                break;
              }
            } catch { }
          }

          // For each discovered account, query session
          for (const acc of accounts) {
            for (const scopes of scopesOptions) {
              try {
                const session = await vscode.authentication.getSession(providerId, scopes, {
                  silent: true,
                  account: acc
                });
                if (session?.accessToken && !sessionsToProcess.some(s => s.id === session.id || s.accessToken === session.accessToken)) {
                  sessionsToProcess.push(session);
                  break;
                }
              } catch { }
            }
          }

          for (const session of sessionsToProcess) {
            if (!session?.accessToken) continue;

            // Resolve real email using Google UserInfo API
            let email: string | undefined;
            let name: string = session.account?.label || 'User';
            let avatarUrl: string | undefined;

            try {
              const userInfo = await ApiClient.request<{ email?: string; name?: string; picture?: string }>(
                OAUTH.USERINFO_URL,
                { accessToken: session.accessToken, timeoutMs: 4000 }
              );
              if (userInfo?.email) email = userInfo.email.trim().toLowerCase();
              if (userInfo?.name) name = userInfo.name;
              if (userInfo?.picture) avatarUrl = userInfo.picture;
            } catch {
              // Fallback to account label
              if (session.account?.label) {
                const raw = session.account.label.trim();
                email = raw.includes('@') ? raw.toLowerCase() : `${raw.toLowerCase()}@gmail.com`;
              }
            }

            if (!email || !email.includes('@')) continue;

            // Attempt to link refresh token if in state.vscdb
            let refreshToken = (session as any).refreshToken || '';
            if (!refreshToken) {
              try {
                const dbInfo = await this.stateDbService.readActiveAccountInfoFromDb();
                if (dbInfo?.email && isEmailMatch(dbInfo.email, email) && dbInfo.tokens?.refreshToken) {
                  refreshToken = dbInfo.tokens.refreshToken;
                }
              } catch { }
            }

            const existing = await this.accountRepo.getAccount(email);
            if (!existing) {
              Logger.getInstance().info(`[Auth Monitor] Auto-capturing new account from ${providerId}: ${email}`);

              await this.accountRepo.saveAccount({
                email,
                name: name || email.split('@')[0],
                avatarUrl,
                accessToken: session.accessToken,
                refreshToken,
                expiresAt: Math.floor(Date.now() / 1000) + 3600
              });

              // Ensure device profile
              const existingProfile = await this.accountRepo.getDeviceProfile(email);
              if (!existingProfile) {
                await this.accountRepo.storeDeviceProfile(email, generateDeviceProfile());
              }

              // Fetch initial balances
              try {
                const balanceInfo = await this.balanceService.getBalanceInfo(session.accessToken);
                const preferredModel = await this.accountRepo.getPreferredModel();
                const savedTokens = await this.accountRepo.getTokens(email);
                await this.ensureTokenScopes(email, savedTokens);
                const status = await this.determineAccountStatus(balanceInfo, preferredModel, savedTokens);
                await this.accountRepo.updateAccount(email, {
                  balances: balanceInfo.balances,
                  plan: balanceInfo.plan,
                  projectId: balanceInfo.projectId,
                  status,
                  lastRefreshedAt: new Date().toISOString()
                });
              } catch (balErr) {
                Logger.getInstance().warn(`[Auth Monitor] Balance fetch failed for ${email}`, balErr);
              }

              this._onAccountsChanged.fire();
              if (config.isNotificationsEnabled()) {
                const i18n = I18nService.getInstance();
                vscode.window.showInformationMessage(
                  i18n.t('service.autoCapturedAccount', { email })
                );
              }
            } else {
              // Existing account: keep tokens up to date
              const storedTokens = await this.accountRepo.getTokens(email);
              const effectiveRefreshToken = refreshToken || storedTokens?.refreshToken || '';
              if (!storedTokens || storedTokens.accessToken !== session.accessToken || (!storedTokens.refreshToken && effectiveRefreshToken)) {
                await this.accountRepo.storeTokens(email, {
                  accessToken: session.accessToken,
                  refreshToken: effectiveRefreshToken,
                  expiresAt: Math.floor(Date.now() / 1000) + 3600
                });
                Logger.getInstance().info(`[Auth Monitor] Updated tokens for existing account: ${email}`);
              }

              if (existing.status === AccountStatus.TOKEN_EXPIRED || existing.status === AccountStatus.ERROR) {
                // A recovered token only means ACTIVE if it also carries the agent
                // scope; otherwise the card would go green while `agy.exe` signs it out.
                const recoveredTokens = await this.accountRepo.getTokens(email);
                await this.ensureTokenScopes(email, recoveredTokens);
                await this.accountRepo.updateAccount(email, {
                  status: this.applyScopeStatus(AccountStatus.ACTIVE, recoveredTokens)
                });
                this._onAccountsChanged.fire();
              }
            }
          }
        } catch (provErr) {
          Logger.getInstance().debug(`Error checking provider ${providerId}`, provErr);
        }
      }
    } catch (e) {
      Logger.getInstance().debug('syncFromAuthenticationSessions error', e);
    }
  }

  /**
   * Helper: compute remaining usable quota percentage (0-100) for an account.
   * Examines preferred model first, or the lowest non-zero primary model balance.
   */
  getAccountUsableQuotaPercentage(account: Account, preferredModel?: string | null): number {
    if (!account || !account.balances) return 100;
    if (account.status === AccountStatus.DEPLETED || account.status === AccountStatus.TOKEN_EXPIRED || account.status === AccountStatus.ERROR) {
      return 0;
    }

    if (preferredModel) {
      const prefVal = getModelBalanceValue(account.balances, preferredModel);
      if (prefVal >= 0) return prefVal;
    }

    // Examine core models (ignoring internal tab/tap prefixes)
    const values: number[] = [];
    for (const [k, v] of Object.entries(account.balances)) {
      const lower = k.toLowerCase();
      if (lower.startsWith('chat') || lower.startsWith('tab') || lower.startsWith('tap')) continue;
      if (typeof v === 'object' && v !== null && 'value' in v) {
        values.push(typeof v.value === 'number' ? v.value : Number(v.value));
      }
    }

    if (values.length === 0) return 100;
    return Math.min(...values);
  }

  /**
   * Lightweight, rapid balance refresh for the currently active Antigravity account.
   * Runs in milliseconds directly against model quotas without artificial delay.
   */
  async refreshActiveAccountFast(force: boolean = false): Promise<Account | null> {
    const activeEmail = await this.getActiveAntigravityEmail();
    if (!activeEmail) return null;

    const account = await this.accountRepo.getAccount(activeEmail);
    if (!account) {
      // Auto-capture if not yet registered!
      return await this.syncActiveAccountFromDb(true);
    }

    const now = Date.now();
    const config = ExtensionConfig.getInstance();
    const preferredModel = await this.accountRepo.getPreferredModel();
    const currentQuota = this.getAccountUsableQuotaPercentage(account, preferredModel);

    // Dynamic throttle: responsive updates without hitting rate limits
    const minThrottleMs = (config.isAdaptiveQuotaPollingEnabled() && currentQuota <= 15) ? 5_000 : 8_000;
    if (!force && (now - this._lastActiveQuotaCheckTime < minThrottleMs)) {
      return account;
    }
    this._lastActiveQuotaCheckTime = now;

    const activeInfo = await this.getActiveAntigravityAccountInfo();
    // Only adopt the session credentials when they provably belong to this account.
    const adopted = await this.adoptSessionTokens(activeEmail, activeInfo);
    let tokens = await this.accountRepo.getTokens(activeEmail);
    if (!tokens && adopted && activeInfo?.tokens) {
      tokens = activeInfo.tokens;
    }

    if (tokens?.refreshToken && (tokens.expiresAt < (Math.floor(Date.now() / 1000) + 120) || !tokens.accessToken)) {
      try {
        const newTokens = await this.authService.refreshAccessToken(tokens.refreshToken);
        tokens.accessToken = newTokens.accessToken;
        tokens.expiresAt = Math.floor(Date.now() / 1000) + newTokens.expiresIn;
        if (newTokens.scopes?.length) tokens.scopes = newTokens.scopes;
        await this.accountRepo.storeTokens(activeEmail, tokens);
      } catch (e) {
        Logger.getInstance().warn(`Could not refresh access token for active account ${activeEmail}`);
        if (isPermanentTokenRevocation(e)) {
          await this.accountRepo.updateAccount(activeEmail, { status: AccountStatus.TOKEN_EXPIRED });
          this._onAccountsChanged.fire();
          return await this.accountRepo.getAccount(activeEmail);
        }
      }
    }

    if (!tokens?.accessToken) return account;

    try {
      if (tokens?.accessToken) {
        const owner = await this.resolveTokenOwnerCached(tokens.accessToken);
        if (owner && !isEmailMatch(owner, activeEmail)) {
          Logger.getInstance().warn(`Skipping fast refresh: the token for ${activeEmail} belongs to ${owner}.`);
          await this.accountRepo.updateAccount(activeEmail, { status: AccountStatus.TOKEN_EXPIRED });
          this._onAccountsChanged.fire();
          return account;
        }
      }

      const preferredModel = await this.accountRepo.getPreferredModel();
      let balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken, {
        fast: true,
        projectId: account.projectId,
        probeModel: preferredModel ?? undefined,
        currentPlan: account.plan,
        checkEligibility: account.status === AccountStatus.INELIGIBLE
      });

      if (balanceInfo.isAuthError && tokens.refreshToken) {
        Logger.getInstance().info(`401 Unauthorized during fast refresh for ${activeEmail}. Attempting token refresh recovery...`);
        try {
          const newTokens = await this.authService.refreshAccessToken(tokens.refreshToken);
          tokens.accessToken = newTokens.accessToken;
          tokens.expiresAt = Math.floor(Date.now() / 1000) + newTokens.expiresIn;
          if (newTokens.scopes?.length) tokens.scopes = newTokens.scopes;
          await this.accountRepo.storeTokens(activeEmail, tokens);
          balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken, {
            fast: true,
            projectId: account.projectId,
            probeModel: preferredModel ?? undefined,
            currentPlan: account.plan,
            checkEligibility: account.status === AccountStatus.INELIGIBLE
          });
        } catch (authErr) {
          Logger.getInstance().warn(`Fast token recovery failed for ${activeEmail}`);
          if (isPermanentTokenRevocation(authErr)) {
            balanceInfo.status = AccountStatus.TOKEN_EXPIRED;
            balanceInfo.isAuthError = true;
          } else {
            balanceInfo.status = undefined;
            balanceInfo.isAuthError = false;
            balanceInfo.hasError = true;
          }
        }
      }

      if (balanceInfo.isRateLimited && !balanceInfo.isDepleted) {
        Logger.getInstance().warn(`Rate limit (429) detected during fast refresh for ${activeEmail}`);
        return account;
      }

      // Never wipe cached balances or trigger rotation on transient startup/network errors
      if (
        balanceInfo.hasError &&
        !balanceInfo.isAuthError &&
        !balanceInfo.isDepleted &&
        !balanceInfo.isIneligible &&
        Object.keys(balanceInfo.balances || {}).length === 0
      ) {
        Logger.getInstance().warn(`Transient error during fast refresh for ${activeEmail}; preserving cached quota.`);
        return account;
      }

      // `balanceInfo.balances` is already the authoritative per-model map returned by
      // fetchAvailableModels; zeroing every model here is what made a single exhausted
      // model look like a fully depleted account (and flipped cards back to 100% on the
      // next refresh). Keep the API values untouched.

      await this.ensureTokenScopes(activeEmail, tokens);
      const rawStatus = await this.determineAccountStatus(balanceInfo, preferredModel, tokens);
      const statusFields = this.buildIneligibleStatusFields(account, rawStatus, balanceInfo);
      const newStatus = statusFields.status;

      const oldBalances = account.balances || {};
      const newBalances = balanceInfo.isDepleted
        ? balanceInfo.balances
        : this.mergeBalancesPreservingResetTime(oldBalances, balanceInfo.balances);
      const hasChanged = this.haveBalancesMeaningfullyChanged(oldBalances, newBalances)
        || account.status !== newStatus
        || account.ineligibleReason !== statusFields.ineligibleReason
        || (balanceInfo.plan !== AccountPlan.UNKNOWN && balanceInfo.plan !== account.plan);

      await this.accountRepo.updateAccount(activeEmail, {
        balances: newBalances,
        plan: balanceInfo.plan !== AccountPlan.UNKNOWN ? balanceInfo.plan : account.plan,
        planLabel: balanceInfo.planLabel ?? account.planLabel,
        projectId: balanceInfo.projectId || account.projectId,
        ...statusFields,
        lastRefreshedAt: new Date().toISOString()
      });

      if (hasChanged) {
        this._onAccountsChanged.fire();
      }

      // Check for auto-switch on depletion (overall account OR active chat model at 0%)!
      const config = ExtensionConfig.getInstance();
      const autoRotate = AutoRotateService.getInstance();
      const chatActivity = autoRotate.getRecentChatActivity();
      const effectiveModel = autoRotate.resolveEffectiveModel(preferredModel, chatActivity);
      const updatedAccount = await this.accountRepo.getAccount(activeEmail);
      const targetModelDepleted = updatedAccount ? autoRotate.isTargetModelDepleted(updatedAccount, effectiveModel) : false;

      if (config.isAutoRotateEnabled() && (newStatus === AccountStatus.DEPLETED || targetModelDepleted)) {
        if (config.isManualSwitchHeld(activeEmail)) {
          Logger.getInstance().info(`[Fast Monitor] Auto-rotation paused: ${activeEmail} was selected manually.`);
        } else {
          Logger.getInstance().info(
            `[Fast Monitor] Active account ${activeEmail} depleted (status=${newStatus}, model=${effectiveModel || 'all'}). Triggering smart auto-switch.`
          );
          await this.triggerAutoRotation(activeEmail, true, {
            targetModel: effectiveModel,
            conversationId: chatActivity.conversationId,
            forceChatResume: chatActivity.wasWorking || chatActivity.isQuotaError,
            triggerSource: 'quota-poll'
          });
        }
      } else if (newStatus !== AccountStatus.DEPLETED && !targetModelDepleted && config.isManualSwitchHeld(activeEmail)) {
        await config.clearManualSwitchHold();
      }

      return updatedAccount;
    } catch (err) {
      Logger.getInstance().error(`Fast refresh failed for active account ${activeEmail}`, err);
      return account;
    }
  }

  /**
   * Merges fresh balance info with the stored one.
   *
   * The result is rebuilt from the API response only: models Google no longer returns
   * (legacy `-high/-low` aliases, `gemini-3.6/3.7-flash-*`, deprecated previews) are
   * dropped instead of being carried forever, which used to leave frozen 0%/100%
   * entries that disagreed with the IDE.
   *
   * The only carried-over value is `resetTime` for models still at 100%: Google answers
   * a rolling "now + window" reset, so re-reading it on every refresh would jump the
   * countdown back to the top.
   */
  private mergeBalancesPreservingResetTime(
    oldBalances: Record<string, any>,
    freshBalances: Record<string, any>
  ): Record<string, any> {
    const now = Date.now();
    const merged: Record<string, any> = {};

    for (const [key, freshEntry] of Object.entries(freshBalances)) {
      if (typeof freshEntry !== 'object' || freshEntry === null) {
        merged[key] = freshEntry;
        continue;
      }

      const entry = { ...freshEntry };
      // Only carry over valid future resetTime if the model is depleted (< 100%) and fresh response lacked one.
      // Models at 100% are fully available and should never retain stale depletion countdowns.
      if (entry.value < 100 && !entry.resetTime) {
        const oldEntry = oldBalances[key];
        if (oldEntry && typeof oldEntry === 'object' && oldEntry.resetTime) {
          const oldTime = new Date(oldEntry.resetTime).getTime();
          if (!isNaN(oldTime) && oldTime > now) {
            entry.resetTime = oldEntry.resetTime;
          }
        }
      }
      merged[key] = entry;
    }

    return merged;
  }

  /**
   * Ignores rolling resetTime drift on 100%-full models so background active polling
   * does not trigger unnecessary full webview re-renders every 6-15 seconds.
   */
  private haveBalancesMeaningfullyChanged(
    oldBalances: Record<string, any>,
    newBalances: Record<string, any>
  ): boolean {
    const oldKeys = Object.keys(oldBalances);
    const newKeys = Object.keys(newBalances);
    if (oldKeys.length !== newKeys.length) return true;

    for (const key of newKeys) {
      if (!(key in oldBalances)) return true;
      const oldV = oldBalances[key];
      const newV = newBalances[key];
      if (typeof oldV !== typeof newV) return true;
      if (typeof newV !== 'object' || newV === null) {
        if (oldV !== newV) return true;
        continue;
      }
      if (oldV.value !== newV.value) return true;
      if ((oldV.displayName || '') !== (newV.displayName || '')) return true;
      if (Boolean(oldV.isAgentModel) !== Boolean(newV.isAgentModel)) return true;
      if (newV.value < 100 && oldV.resetTime !== newV.resetTime) return true;
    }

    return false;
  }

  /**
   * Finds the best healthy account with available quota to switch to.
   * Priority:
   * 1. Preferred model quota > 0 (highest % first)
   * 2. Highest total/average model quota > 0
   * 3. Status ACTIVE / LOW_BALANCE (not DEPLETED, not TOKEN_EXPIRED, not INELIGIBLE)
   */
  async findBestAccountWithQuota(
    currentEmail: string,
    excludedEmails?: Set<string>,
    targetModel?: string | null
  ): Promise<Account | null> {
    const allAccounts = await this.accountRepo.getAllAccounts();
    const preferredModel = await this.accountRepo.getPreferredModel();
    const effectiveModel = targetModel ?? AutoRotateService.getInstance().resolveEffectiveModel(preferredModel);
    return AutoRotateService.getInstance().findBestCandidate(allAccounts, currentEmail, effectiveModel, excludedEmails);
  }


  /**
   * Workflow: Refresh all balances
   * Loops through all stored accounts and updates their credits/status.
   * 
   *   - When auto-refresh is disabled — only the active account gets updated.
   *   - When the user is searching — only the visible accounts are refreshed.
   * @param notify Whether to show toast notification on completion
   * @param options.onAccountStart Called when an individual account starts refreshing
   * @param options.onAccountDone  Called when an individual account finishes (success or skip)
   * @param options.onComplete     Called when all accounts are done
   * @param options.signal         AbortSignal to cancel the refresh mid-loop
   * @param options.orderedEmails  If provided, accounts are refreshed in this order (matching UI display order)
   * @param options.onlyEmails     If provided, only accounts matching these emails are refreshed
   */
  async refreshBalancesWorkflow(
    notify: boolean = true,
    options?: {
      onAccountStart?: (email: string) => void;
      onAccountDone?: (email: string, updatedBalances?: Record<string, any>, updatedStatus?: AccountStatus) => void;
      onAntiBanWait?: (seconds: number, nextEmail: string) => void;
      onComplete?: () => void;
      signal?: AbortSignal;
      orderedEmails?: string[];
      onlyEmails?: string[];
      force?: boolean;
      activeEmail?: string;
    }
  ): Promise<boolean> {
    // ── Guard: Prevent concurrent or rapid-fire refreshes ──
    if (this._isRefreshing) {
      const staleMs = Date.now() - this._refreshStartedAt;
      if (staleMs > AccountService.STALE_REFRESH_MS) {
        // The previous scan died without releasing the lock (window reload, closed
        // panel, aborted host...), which used to block every new scan silently.
        Logger.getInstance().warn(`Stale refresh lock (${Math.round(staleMs / 60_000)} min). Releasing it and starting a new scan.`);
        this._isRefreshing = false;
        this.cancelQueue();
      } else {
        Logger.getInstance().info('Refresh already in progress, ignoring duplicate request.');
        if (notify && ExtensionConfig.getInstance().isNotificationsEnabled()) {
          const i18n = I18nService.getInstance();
          vscode.window.showInformationMessage(i18n.t('service.refreshInProgress'));
        }
        return false;
      }
    }

    const now = Date.now();
    const elapsed = now - this._lastRefreshTime;
    if (!options?.force && elapsed < AccountService.REFRESH_COOLDOWN_MS) {
      const remainingMs = AccountService.REFRESH_COOLDOWN_MS - elapsed;
      const remainingSec = Math.ceil(remainingMs / 1000);
      Logger.getInstance().info(`Refresh cooldown active. Queueing next refresh in ${remainingSec}s.`);

      this.cancelQueue();

      if (notify && ExtensionConfig.getInstance().isNotificationsEnabled()) {
        const i18n = I18nService.getInstance();
        vscode.window.showInformationMessage(
          i18n.t('service.refreshQueued', { seconds: remainingSec })
        );
      }

      this._queuedTimeout = setTimeout(async () => {
        this._queuedTimeout = null;
        try {
          await this.refreshBalancesWorkflow(notify, options);
        } catch (err) {
          Logger.getInstance().error('Error executing queued refresh balances', err);
        }
      }, remainingMs);

      return false;
    }

    this._isRefreshing = true;
    this._refreshStartedAt = now;
    this._lastRefreshTime = now;

    try {
      let accounts = await this.accountRepo.getAllAccounts();
      if (accounts.length === 0) { this._isRefreshing = false; return false; }

      // Filter to specific accounts if requested (e.g., search-filtered refresh)
      if (options?.onlyEmails && options.onlyEmails.length > 0) {
        const filterSet = new Set(options.onlyEmails.map(e => e.toLowerCase()));
        accounts = accounts.filter(a => filterSet.has(a.email.toLowerCase()));
        if (accounts.length === 0) { this._isRefreshing = false; return false; }
      }

      // Reorder accounts to match UI display order if provided
      if (options?.orderedEmails && options.orderedEmails.length > 0) {
        const emailOrder = options.orderedEmails.map(e => e.toLowerCase());
        accounts = [...accounts].sort((a, b) => {
          const aIdx = emailOrder.indexOf(a.email.toLowerCase());
          const bIdx = emailOrder.indexOf(b.email.toLowerCase());
          const aPos = aIdx === -1 ? emailOrder.length : aIdx;
          const bPos = bIdx === -1 ? emailOrder.length : bIdx;
          return aPos - bPos;
        });
      }

      let successCount = 0;
      const config = ExtensionConfig.getInstance();
      let accountsProcessed = 0;
      const activeEmail = options?.activeEmail || await this.getActiveAntigravityEmail();

      for (const account of accounts) {
        // ── Check for cancellation ──
        if (options?.signal?.aborted) {
          Logger.getInstance().info('Refresh cancelled by user.');
          break;
        }

        // ── Check cache if not forced ──
        if (!options?.force) {
          const isActive = activeEmail && isEmailMatch(account.email, activeEmail);
          if (!isActive && account.lastRefreshedAt) {
            const lastRefreshed = new Date(account.lastRefreshedAt).getTime();
            const refreshIntervalMinutes = config.getRefreshIntervalMinutes();
            const cacheDurationMs = refreshIntervalMinutes > 0
              ? refreshIntervalMinutes * 60 * 1000
              : config.getCacheDurationDays() * 24 * 60 * 60 * 1000;
            if (Date.now() - lastRefreshed < cacheDurationMs) {
              Logger.getInstance().info(`Skipping refresh for cached account: ${account.email}`);
              options?.onAccountStart?.(account.email);
              options?.onAccountDone?.(account.email, account.balances, account.status);
              continue;
            }
          }
        }

        // ── Anti-Ban: Dynamic randomized delay ("medio medio": 4s a 8s) ──
        if (accountsProcessed > 0) {
          if (options?.signal?.aborted) {
            Logger.getInstance().info('Refresh cancelled before anti-ban delay.');
            break;
          }

          // Base delay: random entre 4,000ms (4s) y 8,000ms (8s)
          const minDelay = 4000;
          const maxDelay = 8000;
          let delay = Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;

          // Pequeña pausa natural cada 8 a 12 cuentas (6s a 10s) para romper patrones lineales
          if (accountsProcessed % (Math.floor(Math.random() * 5) + 8) === 0) {
            const extraPause = Math.floor(Math.random() * (10000 - 6000 + 1)) + 6000;
            Logger.getInstance().info(`Anti-ban: Pausa natural de ${Math.round(extraPause / 1000)}s tras procesar ${accountsProcessed} cuentas.`);
            delay += extraPause;
          }

          const delaySec = Math.max(1, Math.round(delay / 1000));
          Logger.getInstance().info(`Anti-ban: Esperando ${(delay / 1000).toFixed(1)}s antes de consultar ${account.email}...`);
          options?.onAntiBanWait?.(delaySec, account.email);

          await new Promise<void>(resolve => {
            if (options?.signal?.aborted) {
              resolve();
              return;
            }
            let timer: NodeJS.Timeout | null = null;
            const onAbort = () => {
              if (timer) clearTimeout(timer);
              resolve();
            };
            timer = setTimeout(() => {
              options?.signal?.removeEventListener('abort', onAbort);
              resolve();
            }, delay);
            options?.signal?.addEventListener('abort', onAbort, { once: true });
          });

          if (options?.signal?.aborted) {
            Logger.getInstance().info('Refresh cancelled during anti-ban delay.');
            break;
          }
        }

        accountsProcessed++;

        // Notify UI: this account is starting
        options?.onAccountStart?.(account.email);

        let tokens = await this.accountRepo.getTokens(account.email);
        if (!tokens) {
          options?.onAccountDone?.(account.email);
          continue;
        }

        const now = Math.floor(Date.now() / 1000);

        // Auto-refresh token if needed before API call (for active account, sync live native session first)
        const isActive = activeEmail && isEmailMatch(account.email, activeEmail);
        if (isActive) {
          const activeInfo = await this.getActiveAntigravityAccountInfo();
          // Same rule as everywhere else: never copy a foreign session into a card.
          if (await this.adoptSessionTokens(account.email, activeInfo) && activeInfo?.tokens) {
            tokens.accessToken = activeInfo.tokens.accessToken;
            tokens.expiresAt = activeInfo.tokens.expiresAt;
            if (activeInfo.tokens.refreshToken) {
              tokens.refreshToken = activeInfo.tokens.refreshToken;
            }
          }
        }

        // Check if access token is expiring or missing and refresh it using refreshToken
        if (tokens.refreshToken && (tokens.expiresAt < (now + 300) || !tokens.accessToken)) {
          try {
            const newTokens = await this.authService.refreshAccessToken(tokens.refreshToken);
            tokens.accessToken = newTokens.accessToken;
            tokens.expiresAt = now + newTokens.expiresIn;
            if (newTokens.scopes?.length) tokens.scopes = newTokens.scopes;
            await this.accountRepo.storeTokens(account.email, tokens);
          } catch (e) {
            if (isPermanentTokenRevocation(e)) {
              Logger.getInstance().warn(`Skipping balance fetch for ${account.email}: refresh token permanently revoked.`);
              await this.accountRepo.updateAccount(account.email, { status: AccountStatus.TOKEN_EXPIRED });
              options?.onAccountDone?.(account.email, undefined, AccountStatus.TOKEN_EXPIRED);
            } else {
              Logger.getInstance().warn(`Skipping balance fetch for ${account.email}: transient refresh error.`);
              options?.onAccountDone?.(account.email, account.balances, account.status);
            }
            continue;
          }
        }

        // Identity check: a card must never display another account's quota. Poisoned
        // credentials (one account's tokens stored under another's name) are flagged
        // instead of being used to query the API.
        if (tokens.accessToken) {
          const owner = await this.resolveTokenOwnerCached(tokens.accessToken);
          if (owner && !isEmailMatch(owner, account.email)) {
            Logger.getInstance().warn(`Skipping ${account.email}: its stored token belongs to ${owner}.`);
            await this.accountRepo.updateAccount(account.email, { status: AccountStatus.TOKEN_EXPIRED });
            options?.onAccountDone?.(account.email, account.balances, AccountStatus.TOKEN_EXPIRED);
            continue;
          }
        }

        // Check cancellation again before API call
        if (options?.signal?.aborted) {
          Logger.getInstance().info('Refresh cancelled by user before API call.');
          break;
        }

        // Fetch Balance
        const preferredModel = await this.accountRepo.getPreferredModel();
        let balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken, {
          projectId: account.projectId,
          signal: options?.signal,
          probeModel: preferredModel ?? undefined,
          currentPlan: account.plan,
          forcePlanRefresh: true
        });

        // Automatic 401 recovery: if token was rejected by Google, refresh with refreshToken and retry immediately
        if (balanceInfo.isAuthError && tokens.refreshToken && !options?.signal?.aborted) {
          Logger.getInstance().info(`401 Unauthorized for ${account.email}. Attempting immediate token refresh recovery...`);
          try {
            const newTokens = await this.authService.refreshAccessToken(tokens.refreshToken);
            tokens.accessToken = newTokens.accessToken;
            tokens.expiresAt = Math.floor(Date.now() / 1000) + newTokens.expiresIn;
            if (newTokens.scopes?.length) tokens.scopes = newTokens.scopes;
            await this.accountRepo.storeTokens(account.email, tokens);
            balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken, {
              projectId: account.projectId,
              signal: options?.signal,
              probeModel: preferredModel ?? undefined,
              currentPlan: account.plan,
              forcePlanRefresh: true
            });
          } catch (authErr) {
            Logger.getInstance().warn(`Token recovery failed for ${account.email}`);
            if (isPermanentTokenRevocation(authErr)) {
              balanceInfo.status = AccountStatus.TOKEN_EXPIRED;
              balanceInfo.isAuthError = true;
            } else {
              balanceInfo.status = undefined;
              balanceInfo.isAuthError = false;
              balanceInfo.hasError = true;
            }
          }
        }

        // Safety Guard: Detect Google API rate limit (429) and abort workflow immediately to protect all accounts
        if (balanceInfo.isRateLimited && !balanceInfo.isDepleted) {
          Logger.getInstance().warn(`Rate limit (429) detected while refreshing ${account.email}. Aborting scan to protect remaining accounts!`);
          vscode.window.showWarningMessage('Google API rate limit detected. Refresh stopped immediately to protect accounts from being blocked.');
          options?.onAccountDone?.(account.email, account.balances, account.status);
          break;
        }

        // `balanceInfo.balances` is already the authoritative per-model map returned by
        // fetchAvailableModels; zeroing every model here is what made a single exhausted
        // model look like a fully depleted account (and flipped cards back to 100% on the
        // next refresh). Keep the API values untouched.

        await this.ensureTokenScopes(account.email, tokens);
        const rawStatus = await this.determineAccountStatus(balanceInfo, preferredModel, tokens);
        const statusFields = this.buildIneligibleStatusFields(account, rawStatus, balanceInfo);
        const status = statusFields.status;

        if (!balanceInfo.hasError) {
          successCount++;
        }

        const oldBalances = account.balances || {};
        const mergedBalances = balanceInfo.isDepleted
          ? balanceInfo.balances
          : this.mergeBalancesPreservingResetTime(oldBalances, balanceInfo.balances);

        await this.accountRepo.updateAccount(account.email, {
          balances: mergedBalances,
          plan: balanceInfo.plan !== AccountPlan.UNKNOWN ? balanceInfo.plan : account.plan,
          planLabel: balanceInfo.planLabel ?? account.planLabel,
          projectId: balanceInfo.projectId || account.projectId,
          ...statusFields,
          lastRefreshedAt: new Date().toISOString()
        });

        // Notify UI: this account is done with updated data
        options?.onAccountDone?.(account.email, mergedBalances, status);

        // Check if we need to auto-rotate (and avoid popping up dozens of toasts during batch scans)
        const currentActiveEmail = await this.getActiveAntigravityEmail();
        const isCurrentActive = !!currentActiveEmail && isEmailMatch(account.email, currentActiveEmail);

        if (config.isLowCreditNotificationsEnabled() && isCurrentActive && !balanceInfo.hasError) {
          const i18n = I18nService.getInstance();
          if (status === AccountStatus.DEPLETED) {
            vscode.window.showWarningMessage(i18n.t('notifications.depleted', { email: account.email }));
          } else if (status === AccountStatus.LOW_BALANCE) {
            let totalCredits = 0;
            if (preferredModel) {
              totalCredits = getModelBalanceValue(balanceInfo.balances, preferredModel);
            } else {
              const values = Object.values(balanceInfo.balances);
              totalCredits = values.reduce((sum: number, val: any) => sum + (typeof val === 'number' ? val : (val?.value || 0)), 0);
            }
            vscode.window.showWarningMessage(i18n.t('notifications.lowBalance', { email: account.email, amount: totalCredits }));
          }
        }

        const isAutoRotate = ExtensionConfig.getInstance().isAutoRotateEnabled();
        if (isAutoRotate && status === AccountStatus.DEPLETED && isCurrentActive) {
          Logger.getInstance().info(`Active account ${account.email} is depleted and auto-rotate is enabled.`);
          await this.triggerAutoRotation(account.email, true);
        }
      }

      const wasCancelled = !!options?.signal?.aborted;

      if (wasCancelled) {
        // Don't show "all refreshed" — show cancellation notice instead
        if (notify) {
          const i18n = I18nService.getInstance();
          vscode.window.showInformationMessage(i18n.t('accounts.refreshCancelled'));
        }
      } else if (notify && successCount > 0 && ExtensionConfig.getInstance().isNotificationsEnabled()) {
        const i18n = I18nService.getInstance();
        vscode.window.showInformationMessage(i18n.t('notifications.refreshComplete'));
      }

      // Update global refresh timestamp
      await this.accountRepo.setBalancesLastRefreshed(Date.now());

      // Notify UI: all done
      options?.onComplete?.();

      this._onAccountsChanged.fire();
      return !wasCancelled;
    } finally {
      this._isRefreshing = false;
    }
  }

  /**
   * Resolves which Google account an access token belongs to. Used to detect
   * identity/token mismatches before injecting or persisting credentials.
   * Returns null when the token cannot be verified (offline, 5xx, expired...).
   */
  async resolveTokenOwner(accessToken?: string): Promise<string | null> {
    if (!accessToken) return null;
    try {
      const info = await ApiClient.request<{ email?: string }>(OAUTH.USERINFO_URL, {
        accessToken,
        timeoutMs: 5000
      });
      const email = info?.email?.trim().toLowerCase();
      return email && email.includes('@') ? email : null;
    } catch {
      return null;
    }
  }

  /**
   * Cached variant of {@link resolveTokenOwner}. Owners are immutable for a token, so a
   * 30 minute cache keeps the identity guard free on the hot refresh path.
   */
  private async resolveTokenOwnerCached(accessToken?: string): Promise<string | null> {
    if (!accessToken) return null;
    const key = accessToken.slice(-24);
    const hit = this._tokenOwnerCache.get(key);
    if (hit && Date.now() - hit.at < AccountService.TOKEN_OWNER_CACHE_MS) {
      return hit.owner;
    }
    const owner = await this.resolveTokenOwner(accessToken);
    if (owner) {
      this._tokenOwnerCache.set(key, { owner, at: Date.now() });
    }
    return owner;
  }

  /**
   * Adopts the live session credentials for `email` only when they provably belong to
   * it. Blindly copying them is what poisoned cards in the past: the session could hold
   * one account's token while the card being refreshed held another's name, so every
   * later quota read reported the wrong account.
   */
  private async adoptSessionTokens(
    email: string,
    session: { email: string | null; tokens: { accessToken: string; refreshToken: string; expiresAt: number } | null } | null
  ): Promise<boolean> {
    const tokens = session?.tokens;
    if (!tokens?.accessToken) return false;

    const sessionEmail = session?.email?.trim().toLowerCase();
    if (sessionEmail && !isEmailMatch(sessionEmail, email)) {
      Logger.getInstance().warn(
        `Ignoring session tokens for ${email}: the IDE session identifies as ${sessionEmail}.`
      );
      return false;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const stored = await this.accountRepo.getTokens(email);
    const incomingRefresh = tokens.refreshToken?.trim() || '';
    const storedRefresh = stored?.refreshToken?.trim() || '';
    const refreshTokenChanged = !!incomingRefresh && incomingRefresh !== storedRefresh;

    if (tokens.expiresAt && tokens.expiresAt <= nowSec + 30) {
      if (stored && incomingRefresh && (!storedRefresh || refreshTokenChanged)) {
        await this.accountRepo.storeTokens(email, {
          ...stored,
          refreshToken: incomingRefresh,
          scopes: refreshTokenChanged ? [] : stored.scopes
        });
        if (refreshTokenChanged) {
          Logger.getInstance().info(`Adopted updated refresh_token from vault for ${email}.`);
        }
      }
      return false;
    }

    const owner = await this.resolveTokenOwnerCached(tokens.accessToken);
    if (owner && !isEmailMatch(owner, email)) {
      Logger.getInstance().warn(`Ignoring session tokens for ${email}: they belong to ${owner}.`);
      return false;
    }

    const mergedTokens = {
      accessToken: tokens.accessToken,
      refreshToken: incomingRefresh || storedRefresh,
      expiresAt: tokens.expiresAt || stored?.expiresAt || 0,
      scopes: refreshTokenChanged ? [] : stored?.scopes
    };

    await this.accountRepo.storeTokens(email, mergedTokens);
    return true;
  }

  /**
   * Guarantees that the stored credentials really belong to `email`, healing them in
   * place instead of asking the user to delete and re-add the account.
   *
   * Healing order:
   *  1. The current access token already belongs to the account -> nothing to do.
   *  2. Exchange the stored refresh token for a fresh access token and re-check.
   *
   * No browser is ever opened here: a switch must stay a silent, one-click action.
   * When even the refresh token belongs to another account the credential simply
   * cannot be recreated without Google's consent, so the card is marked as expired
   * (which exposes the explicit "Re-sign in" button) and the switch is aborted with
   * a precise message. That button, never the switch itself, is what opens Google.
   *
   * Returns null when the credentials cannot be healed silently.
   */
  private async ensureCredentialsBelongTo(
    email: string,
    tokens: AccountTokens
  ): Promise<AccountTokens | null> {
    const owner = await this.resolveTokenOwnerCached(tokens.accessToken);
    if (owner && isEmailMatch(owner, email)) {
      return tokens;
    }

    if (!owner) {
      Logger.getInstance().info(`Access token stored for ${email} is expired or invalid. Attempting pre-emptive refresh...`);
    } else {
      Logger.getInstance().warn(`Access token stored for ${email} belongs to ${owner}. Trying the refresh token...`);
    }
    if (tokens.refreshToken) {
      try {
        const refreshed = await this.authService.refreshAccessToken(tokens.refreshToken);
        const candidate: AccountTokens = {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken || tokens.refreshToken,
          expiresAt: Math.floor(Date.now() / 1000) + refreshed.expiresIn,
          scopes: refreshed.scopes
        };
        const candidateOwner = await this.resolveTokenOwner(candidate.accessToken);
        if (candidateOwner && isEmailMatch(candidateOwner, email)) {
          await this.accountRepo.storeTokens(email, candidate);
          Logger.getInstance().info(`Healed credentials for ${email} through its refresh token.`);
          return candidate;
        }
        if (candidateOwner) {
          Logger.getInstance().warn(
            `Refresh token stored for ${email} also belongs to ${candidateOwner}; it cannot be healed without consent.`
          );
        } else {
          Logger.getInstance().warn(
            `Candidate access token for ${email} could not be verified with Google (invalid/revoked).`
          );
        }
      } catch (refreshErr) {
        Logger.getInstance().warn(`Refresh token rejected for ${email}.`, refreshErr);
        if (!isPermanentTokenRevocation(refreshErr) && !owner) {
          return null;
        }
      }
    }

    await this.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
    this._onAccountsChanged.fire();
    return null;
  }

  /**
   * Refreshes the balance for a single account.
   * Used when auto-refresh is disabled — only the active account gets updated.
   * Follows the same per-account logic as refreshBalancesWorkflow.
   */
  async refreshSingleAccountBalance(
    email: string,
    callbacks?: {
      onStart?: (email: string) => void;
      onDone?: (email: string, balances?: Record<string, any>, status?: AccountStatus) => void;
    },
    options?: {
      force?: boolean;
    }
  ): Promise<void> {
    const account = await this.accountRepo.getAccount(email);
    if (!account) return;

    // Safety Guard: Per-account debounce cooldown (30 seconds) unless explicitly forced
    if (!options?.force && account.lastRefreshedAt) {
      const elapsed = Date.now() - new Date(account.lastRefreshedAt).getTime();
      if (elapsed < 30_000) {
        Logger.getInstance().info(`Skipping single account refresh for ${email}: refreshed ${Math.round(elapsed / 1000)}s ago (cooldown 30s).`);
        callbacks?.onDone?.(email, account.balances, account.status);
        return;
      }
    }

    callbacks?.onStart?.(email);

    let tokens = await this.accountRepo.getTokens(email);
    const activeEmail = await this.getActiveAntigravityEmail();
    const isActive = activeEmail && isEmailMatch(email, activeEmail);

    if (isActive) {
      const activeInfo = await this.getActiveAntigravityAccountInfo();
      if (await this.adoptSessionTokens(email, activeInfo) && activeInfo?.tokens) {
        tokens = activeInfo.tokens;
      }
    }

    if (!tokens) {
      callbacks?.onDone?.(email);
      return;
    }

    const now = Math.floor(Date.now() / 1000);

    // Auto-refresh token if needed before API call
    if (tokens.refreshToken && (tokens.expiresAt < (now + 120) || !tokens.accessToken)) {
      try {
        const newTokens = await this.authService.refreshAccessToken(tokens.refreshToken);
        tokens.accessToken = newTokens.accessToken;
        tokens.expiresAt = now + newTokens.expiresIn;
        if (newTokens.scopes?.length) tokens.scopes = newTokens.scopes;
        await this.accountRepo.storeTokens(email, tokens);
      } catch (e) {
        if (isPermanentTokenRevocation(e)) {
          Logger.getInstance().warn(`Skipping balance fetch for ${email}: refresh token permanently revoked.`);
          await this.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
          callbacks?.onDone?.(email, undefined, AccountStatus.TOKEN_EXPIRED);
        } else {
          Logger.getInstance().warn(`Skipping balance fetch for ${email}: transient refresh error.`);
          callbacks?.onDone?.(email, account.balances, account.status);
        }
        return;
      }
    }

    if (tokens.accessToken) {
      const owner = await this.resolveTokenOwnerCached(tokens.accessToken);
      if (owner && !isEmailMatch(owner, email)) {
        Logger.getInstance().warn(`Skipping refresh for ${email}: its stored token belongs to ${owner}.`);
        await this.accountRepo.updateAccount(email, { status: AccountStatus.TOKEN_EXPIRED });
        callbacks?.onDone?.(email, account.balances, AccountStatus.TOKEN_EXPIRED);
        return;
      }
    }

    const config = ExtensionConfig.getInstance();
    const preferredModelForProbe = await this.accountRepo.getPreferredModel();
    let balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken, {
      projectId: account.projectId,
      probeModel: preferredModelForProbe ?? undefined,
      currentPlan: account.plan,
      forcePlanRefresh: true
    });

    // Automatic 401 recovery: if token was rejected, refresh with refreshToken and retry immediately
    if (balanceInfo.isAuthError && tokens.refreshToken) {
      Logger.getInstance().info(`401 Unauthorized for single account ${email}. Attempting immediate token refresh recovery...`);
      try {
        const newTokens = await this.authService.refreshAccessToken(tokens.refreshToken);
        tokens.accessToken = newTokens.accessToken;
        tokens.expiresAt = Math.floor(Date.now() / 1000) + newTokens.expiresIn;
        if (newTokens.scopes?.length) tokens.scopes = newTokens.scopes;
        await this.accountRepo.storeTokens(email, tokens);
        balanceInfo = await this.balanceService.getBalanceInfo(tokens.accessToken, {
          projectId: account.projectId,
          probeModel: preferredModelForProbe ?? undefined,
          currentPlan: account.plan,
          forcePlanRefresh: true
        });
      } catch (authErr) {
        Logger.getInstance().warn(`Token recovery failed for ${email}`);
        if (isPermanentTokenRevocation(authErr)) {
          balanceInfo.status = AccountStatus.TOKEN_EXPIRED;
          balanceInfo.isAuthError = true;
        } else {
          balanceInfo.status = undefined;
          balanceInfo.isAuthError = false;
          balanceInfo.hasError = true;
        }
      }
    }

    // Safety Guard: Detect Google API rate limit (429) ONLY if not depleted
    if (balanceInfo.isRateLimited && !balanceInfo.isDepleted) {
      Logger.getInstance().warn(`Rate limit (429) hit while refreshing single account ${email}.`);
      vscode.window.showWarningMessage('Google API rate limit detected for this account. Please wait before retrying.');
      callbacks?.onDone?.(email, account.balances, account.status);
      return;
    }

    // `balanceInfo.balances` already mirrors the API; never overwrite it with zeros.

    const preferredModel = await this.accountRepo.getPreferredModel();
    await this.ensureTokenScopes(email, tokens);
    const rawStatus = await this.determineAccountStatus(balanceInfo, preferredModel, tokens);
    const statusFields = this.buildIneligibleStatusFields(account, rawStatus, balanceInfo);
    const status = statusFields.status;

    const oldBalances = account.balances || {};
    const mergedBalances = balanceInfo.isDepleted
      ? balanceInfo.balances
      : this.mergeBalancesPreservingResetTime(oldBalances, balanceInfo.balances);

    await this.accountRepo.updateAccount(email, {
      balances: mergedBalances,
      plan: balanceInfo.plan !== AccountPlan.UNKNOWN ? balanceInfo.plan : account.plan,
      planLabel: balanceInfo.planLabel ?? account.planLabel,
      projectId: balanceInfo.projectId || account.projectId,
      ...statusFields,
      lastRefreshedAt: new Date().toISOString()
    });

    callbacks?.onDone?.(email, mergedBalances, status);

    // Trigger low balance warning native notification if enabled
    if (config.isLowCreditNotificationsEnabled() && !balanceInfo.hasError) {
      const i18n = I18nService.getInstance();
      if (status === AccountStatus.DEPLETED) {
        vscode.window.showWarningMessage(i18n.t('notifications.depleted', { email }));
      } else if (status === AccountStatus.LOW_BALANCE) {
        let totalCredits = 0;
        if (preferredModel) {
          totalCredits = getModelBalanceValue(balanceInfo.balances, preferredModel);
        } else {
          const values = Object.values(balanceInfo.balances);
          totalCredits = values.reduce((sum: number, val: any) => sum + (typeof val === 'number' ? val : (val?.value || 0)), 0);
        }
        vscode.window.showWarningMessage(i18n.t('notifications.lowBalance', { email, amount: totalCredits }));
      }
    }

    const isAutoRotate = ExtensionConfig.getInstance().isAutoRotateEnabled();
    if (isAutoRotate && status === AccountStatus.DEPLETED) {
      const currentActive = await this.getActiveAntigravityEmail();
      if (currentActive && isEmailMatch(email, currentActive)) {
        Logger.getInstance().info(`Active account ${email} is depleted and auto-rotate is enabled.`);
        await this.triggerAutoRotation(email, true);
      }
    }

    // Update global refresh timestamp
    await this.accountRepo.setBalancesLastRefreshed(Date.now());
    this._onAccountsChanged.fire();
  }

  /**
   * Workflow: Re-authenticate an account with an expired token
   * Runs the OAuth flow again for the SAME email, verifies identity,
   * and updates stored tokens without losing any account data (alias, device profile, etc.).
   */
  async reAuthenticateWorkflow(email: string): Promise<void> {
    const i18n = I18nService.getInstance();

    try {
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: i18n.t('auth.reAuthenticating', { email }),
        cancellable: false
      }, async (progress) => {

        // 1. Run the OAuth login flow (opens browser). The email is passed as a hint so
        // Google preselects the account the card belongs to.
        const { tokens, profile } = await this.authService.login(email);

        // 2. SECURITY CHECK: Verify the returned email matches the original account
        if (profile.email.toLowerCase() !== email.toLowerCase()) {
          throw new Error(i18n.t('service.reAuthEmailMismatch', {
            expected: email,
            actual: profile.email
          }));
        }

        progress.report({ message: i18n.t('common.loading') });

        // 3. Update stored tokens (preserves all other account data). The scopes
        // are persisted here too: this is the re-consent that adds `aicode` to
        // accounts minted before the scope was requested.
        const expiresAt = Math.floor(Date.now() / 1000) + tokens.expiresIn;
        const refreshed: AccountTokens = {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: expiresAt,
          scopes: tokens.scopes
        };
        await this.accountRepo.storeTokens(email, refreshed);
        await this.ensureTokenScopes(email, refreshed);

        // 4. Update avatar if changed
        if (profile.picture) {
          await this.accountRepo.updateAccount(email, {
            avatarUrl: profile.picture
          });
        }

        // 5. Reset status. Re-consent normally grants `aicode`; if Google still
        // omits it, the card must stay honest instead of claiming ACTIVE.
        await this.accountRepo.updateAccount(email, {
          status: this.applyScopeStatus(AccountStatus.ACTIVE, refreshed)
        });

        Logger.getInstance().info(`Successfully re-authenticated ${email}`);
        vscode.window.showInformationMessage(i18n.t('service.reAuthSuccess', { email }));

        this._onAccountsChanged.fire();

        // 6. If this is the account the IDE is running as, the agent credential
        // was signed out when the old scope-less token was rejected. Re-inject
        // the fresh token so `gemini:antigravity` is restored without a delete
        // and re-add; the injection restarts the IDE/agent by design.
        const activeEmail = await this.getActiveAntigravityEmail();
        if (activeEmail && isEmailMatch(email, activeEmail)) {
          let deviceProfile = await this.accountRepo.getDeviceProfile(email);
          if (!deviceProfile) {
            deviceProfile = generateDeviceProfile();
            await this.accountRepo.storeDeviceProfile(email, deviceProfile);
          }
          const account = await this.accountRepo.getAccount(email);
          if (account) {
            await this.stateDbService.injectAccountState(
              account,
              refreshed,
              deviceProfile,
              true,
              'manual'
            );
          }
          return;
        }

        // 7. Immediately evaluate quota and eligibility to restore account if Google cleared the block
        try {
          const account = await this.accountRepo.getAccount(email);
          const balanceInfo = await this.balanceService.getBalanceInfo(refreshed.accessToken, {
            projectId: account?.projectId,
            forcePlanRefresh: true,
            checkEligibility: true
          });
          const preferredModel = await this.accountRepo.getPreferredModel();
          const rawStatus = await this.determineAccountStatus(balanceInfo, preferredModel, refreshed);
          const statusFields = this.buildIneligibleStatusFields(
            account ? { ...account, manualIneligible: false } : null,
            rawStatus,
            balanceInfo
          );
          const newBalances = balanceInfo.balances;
          await this.accountRepo.updateAccount(email, {
            ...statusFields,
            balances: newBalances,
            plan: balanceInfo.plan !== AccountPlan.UNKNOWN ? balanceInfo.plan : undefined,
            planLabel: balanceInfo.planLabel,
            projectId: balanceInfo.projectId || account?.projectId,
            lastRefreshedAt: new Date().toISOString()
          });
          this._onAccountsChanged.fire();
          vscode.window.showInformationMessage(i18n.t('service.reAuthSuccess', { email }));
        } catch (balErr) {
          Logger.getInstance().debug('Failed immediate balance check after re-auth', balErr);
          this.refreshBalancesWorkflow(false).catch(() => { });
        }
      });
    } catch (error: any) {
      Logger.getInstance().error(`Re-authentication failed for ${email}`, error);
      vscode.window.showErrorMessage(i18n.t('service.reAuthFailed', { email, error: error.message }));
    }
  }

  /**
   * Workflow: Remove account
   * Prompts for confirmation and wipes data.
   */
  async removeAccountWorkflow(email: string): Promise<void> {
    const i18n = I18nService.getInstance();
    const actionYes = i18n.t('common.delete');

    const choice = await vscode.window.showWarningMessage(
      i18n.t('accounts.confirmDelete') + ` (${email})`,
      actionYes,
      i18n.t('common.cancel')
    );

    if (choice === actionYes) {
      await this.accountRepo.removeAccount(email);
      vscode.window.showInformationMessage(i18n.t('service.accountRemoved', { email }));
      this._onAccountsChanged.fire();
    }
  }

  /**
   * Reacts immediately when the live chat transcript reports a real quota interruption.
   * Verifies quota via fast API refresh first and refuses to rotate if the live API
   * confirms the account still has remaining quota (preventing false-positive switches
   * on paid accounts or transient errors).
   */
  public async handleLiveChatQuotaInterrupt(activeEmail: string, interrupt: RecentChatActivityResult): Promise<void> {
    if (this._isSwitching) {
      return;
    }
    const guard = AutoRotateGuardService.getInstance();
    const guardDecision = guard.evaluateAutoRotateGuard(activeEmail);
    if (!guardDecision.allowed) {
      Logger.getInstance().debug(
        `[Smart Auto-Rotate] Ignoring live chat interrupt for ${activeEmail}: ${guardDecision.detail || guardDecision.reason}`
      );
      return;
    }

    const autoRotate = AutoRotateService.getInstance();
    await autoRotate.markErrorSignatureHandled(interrupt.errorSignature);

    // Authoritative check: fetch fresh balances from Google PA first
    // (if truly depleted or target model is 0%, refreshActiveAccountFast triggers rotation itself)
    const beforeRefreshMs = Date.now();
    const refreshed = await this.refreshActiveAccountFast(true);
    if (this._isSwitching) {
      return;
    }

    const currentActive = await this.getActiveAntigravityEmail();
    if (!currentActive || !isEmailMatch(currentActive, activeEmail)) {
      return;
    }

    const preferredModel = await this.accountRepo.getPreferredModel();
    const effectiveModel = interrupt.activeModel ?? autoRotate.resolveEffectiveModel(preferredModel);
    const refreshedAtMs = refreshed?.lastRefreshedAt ? Date.parse(refreshed.lastRefreshedAt) : 0;
    const apiVerifiedFresh = Number.isFinite(refreshedAtMs) && refreshedAtMs >= beforeRefreshMs - 2000;

    // Never blindly rotate any account (free or paid) unless the live API just confirmed depletion
    if (!refreshed || !apiVerifiedFresh) {
      Logger.getInstance().warn(
        `[Smart Auto-Rotate] Aborted unverified rotation for ${activeEmail}: live API refresh did not confirm depletion.`
      );
      return;
    }

    const targetDepleted = autoRotate.isTargetModelDepleted(refreshed, effectiveModel);
    const usableQuota = this.getAccountUsableQuotaPercentage(refreshed, effectiveModel);
    if (refreshed.status !== AccountStatus.DEPLETED && !targetDepleted && usableQuota > 0) {
      Logger.getInstance().info(
        `[Smart Auto-Rotate] Aborted rotation for ${activeEmail}: live API confirmed remaining quota (${usableQuota}%, plan=${refreshed.plan}, model=${effectiveModel || 'all'}).`
      );
      return;
    }

    await this.triggerAutoRotation(activeEmail, true, {
      targetModel: effectiveModel,
      conversationId: interrupt.conversationId,
      forceChatResume: true,
      triggerSource: 'transcript-error'
    });
  }

  /**
   * Helper to automatically switch to the next healthy account with quota when active runs out.
   */
  public async triggerAutoRotation(
    depletedEmail: string,
    isAutomatic: boolean = true,
    rotationContext?: AutoRotationContext
  ): Promise<void> {
    if (this._isSwitching) {
      Logger.getInstance().info('Auto-rotation already in progress, skipping duplicate call.');
      return;
    }

    const config = ExtensionConfig.getInstance();
    const guard = AutoRotateGuardService.getInstance();
    const i18n = I18nService.getInstance();

    if (isAutomatic && config.isManualSwitchHeld(depletedEmail)) {
      Logger.getInstance().info(`[Auto-Switch] Auto-rotation paused: ${depletedEmail} was selected manually.`);
      return;
    }

    if (isAutomatic) {
      const decision = guard.evaluateAutoRotateGuard(depletedEmail);
      if (!decision.allowed) {
        Logger.getInstance().warn(
          `[Auto-Switch] Blocked by guard (${decision.reason}): ${decision.detail || 'loop protection'}`
        );
        if (decision.reason === 'circuit-breaker' && decision.shouldNotify) {
          guard.markPauseNotified();
          const actionDisable = i18n.t('service.autoRotateDisableAction');
          const actionResume = i18n.t('service.autoRotateResumeAction');
          vscode.window
            .showWarningMessage(
              i18n.t('service.autoRotateCircuitBreaker', { reason: decision.detail || 'loop protection' }),
              actionDisable,
              actionResume
            )
            .then(choice => {
              if (choice === actionDisable) {
                config.setAutoRotateEnabled(false).catch(() => {});
              } else if (choice === actionResume) {
                guard.resetCircuitBreaker();
              }
            });
        }
        return;
      }
    }

    const allAccounts = await this.accountRepo.getAllAccounts();
    if (allAccounts.length <= 1) {
      Logger.getInstance().info('Auto-rotation skipped: only one account registered.');
      return;
    }

    if (isAutomatic && !guard.acquireSwitchLock(depletedEmail)) {
      Logger.getInstance().info('[Auto-Switch] Skipped: another Antigravity window already holds the switch lock.');
      return;
    }

    this._isSwitching = true;
    let didTriggerRestart = false;

    try {
      const autoRotate = AutoRotateService.getInstance();
      const preferredModel = await this.accountRepo.getPreferredModel();
      const effectiveModel = rotationContext?.targetModel ?? autoRotate.resolveEffectiveModel(preferredModel);

      // Verify candidate quota LIVE before closing Antigravity so stale/depleted accounts
      // never cause a domino restart chain across the account list.
      const nextAccount = isAutomatic
        ? await selectVerifiedAutoRotateCandidate(
            {
              accountRepo: this.accountRepo,
              authService: this.authService,
              balanceService: this.balanceService,
              isPermanentRevocation: isPermanentTokenRevocation,
              determineStatus: (info, pref, toks) => this.determineAccountStatus(info, pref, toks),
              getUsableQuota: (acc, model) => this.getAccountUsableQuotaPercentage(acc, model),
              notifyChanged: () => this._onAccountsChanged.fire()
            },
            depletedEmail,
            effectiveModel,
            preferredModel
          )
        : await this.findBestAccountWithQuota(depletedEmail, undefined, effectiveModel);

      if (!nextAccount) {
        Logger.getInstance().warn(
          `Active account ${depletedEmail} is depleted (model=${effectiveModel || 'all'}), and no other verified healthy accounts with quota are available.`
        );
        if (isAutomatic) {
          guard.recordCooldown(depletedEmail, effectiveModel);
        }
        const noticeKey = `${depletedEmail.toLowerCase()}|${effectiveModel || '*'}`;
        const lastNotice = this._lastNoCandidateNoticeAt.get(noticeKey) || 0;
        if (!isAutomatic || Date.now() - lastNotice >= AccountService.NO_CANDIDATE_NOTICE_COOLDOWN_MS) {
          this._lastNoCandidateNoticeAt.set(noticeKey, Date.now());
          vscode.window.showWarningMessage(
            i18n.t('service.autoRotateNoCandidate', { email: depletedEmail })
          );
        }
        return;
      }

      Logger.getInstance().info(
        `[Auto-Switch] Verified candidate ${nextAccount.email} for depleted ${depletedEmail} (model=${effectiveModel || 'all'}, source=${rotationContext?.triggerSource || 'default'})`
      );

      // Configurable pre-switch notice countdown (default 0s = instant reload)
      const noticeSeconds = config.getNoticeDurationSeconds();
      if (noticeSeconds > 0) {
        let isCancelled = false;
        await new Promise<void>((resolve) => {
          let remaining = noticeSeconds;
          const msg = vscode.window.showInformationMessage(
            `[Auto-Switch] Switching to ${nextAccount.email} in ${remaining}s...`,
            'Cancel'
          );
          const timer = setInterval(() => {
            remaining--;
            if (remaining <= 0) {
              clearInterval(timer);
              resolve();
            }
          }, 1000);

          msg.then(choice => {
            if (choice === 'Cancel') {
              isCancelled = true;
              clearInterval(timer);
              resolve();
            }
          });
        });

        if (isCancelled) {
          Logger.getInstance().info('Auto-rotation cancelled by user via notice countdown.');
          return;
        }
      }

      // Persist rotation commit atomically to disk BEFORE triggering quit/restart
      guard.recordRotationCommit(
        depletedEmail,
        nextAccount.email,
        effectiveModel,
        rotationContext?.triggerSource || 'default'
      );

      const res = await this.switchAccountWorkflow(nextAccount.email, {
        skipPrompt: true,
        reason: 'depleted',
        conversationId: rotationContext?.conversationId,
        forceChatResume: rotationContext?.forceChatResume
      });
      if (res === 'success') {
        didTriggerRestart = true;
      } else {
        Logger.getInstance().warn(
          `[Auto-Switch] Switch to verified candidate ${nextAccount.email} ended with status=${res}.`
        );
      }
    } finally {
      this._isSwitching = false;
      if (!didTriggerRestart) {
        guard.releaseSwitchLock();
      }
    }
  }
}

