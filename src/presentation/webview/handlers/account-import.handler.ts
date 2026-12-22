/**
 * Account Import Handler
 *
 * Supports importing accounts from:
 *   1. Antigravity Account backups (v2 encrypted JSON, v1 legacy JSON/Base64)
 *   2. Universal OAuth refresh-token files (.json / .csv / .txt) or pasted tokens
 */

import * as fs from 'fs';
import * as vscode from 'vscode';
import { Account, AccountPlan, AccountStatus } from '../../../core/domain/models/account.model';
import { generateDeviceProfile } from '../../../core/domain/models/device-profile.model';
import { Logger } from '../../../core/utils/logger';
import { I18nService } from '../../../i18n/i18n.service';
import { AuthService } from '../../../infrastructure/auth/auth.service';
import { ParsedTokenEntry, parseUniversalTokenList } from '../../../infrastructure/import/token-list.parser';
import {
  ExportedAccount,
  isAntigravityBackupContent,
  readAndValidateBackupFile,
} from './account-backup.parser';
import { AccountImportDeps, persistImportedAccounts } from './account-import.persistence';

export {
  ExportedAccount,
  ExportPayload,
  EncryptedEnvelope,
  LegacyExportPayload,
} from './account-backup.parser';
export { AccountImportDeps } from './account-import.persistence';

const TOKEN_RESOLVE_DELAY_MS = 600;

/**
 * Interactive import entrypoint triggered from the sidebar "Import" button.
 */
export async function handleImportInteractive(deps: AccountImportDeps): Promise<void> {
  const i18n = I18nService.getInstance();

  interface SourceOption extends vscode.QuickPickItem {
    sourceType: 'backup' | 'tokens-file' | 'tokens-paste';
  }

  const options: SourceOption[] = [
    {
      label: `$(file-code) ${i18n.t('accounts.importFromBackup')}`,
      detail: i18n.t('accounts.importFromBackupDetail'),
      sourceType: 'backup',
    },
    {
      label: `$(key) ${i18n.t('accounts.importFromTokenFile')}`,
      detail: i18n.t('accounts.importFromTokenFileDetail'),
      sourceType: 'tokens-file',
    },
    {
      label: `$(clippy) ${i18n.t('accounts.importPasteTokens')}`,
      detail: i18n.t('accounts.importPasteTokensDetail'),
      sourceType: 'tokens-paste',
    },
  ];

  const picked = await vscode.window.showQuickPick(options, {
    placeHolder: i18n.t('accounts.importSourcePlaceholder'),
  });
  if (!picked) return;

  if (picked.sourceType === 'tokens-file') {
    await promptAndImportTokenFile(deps);
    return;
  }
  if (picked.sourceType === 'tokens-paste') {
    await promptAndImportPastedTokens(deps);
    return;
  }
  await promptAndImportBackupFile(deps);
}

/**
 * Direct token-import entrypoint (Command Palette: `antigravity-account.importTokens`).
 */
export async function handleImportTokens(deps: AccountImportDeps): Promise<void> {
  const i18n = I18nService.getInstance();

  interface TokenModeOption extends vscode.QuickPickItem {
    mode: 'file' | 'paste';
  }

  const picked = await vscode.window.showQuickPick<TokenModeOption>(
    [
      {
        label: `$(key) ${i18n.t('accounts.importFromTokenFile')}`,
        detail: i18n.t('accounts.importFromTokenFileDetail'),
        mode: 'file',
      },
      {
        label: `$(clippy) ${i18n.t('accounts.importPasteTokens')}`,
        detail: i18n.t('accounts.importPasteTokensDetail'),
        mode: 'paste',
      },
    ],
    { placeHolder: i18n.t('accounts.importSourcePlaceholder') }
  );
  if (!picked) return;

  if (picked.mode === 'file') {
    await promptAndImportTokenFile(deps);
  } else {
    await promptAndImportPastedTokens(deps);
  }
}

async function promptAndImportBackupFile(deps: AccountImportDeps): Promise<void> {
  const logger = Logger.getInstance();
  const i18n = I18nService.getInstance();

  try {
    const fileUris = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: {
        'JSON / Token Files': ['json', 'csv', 'txt'],
        'JSON Files': ['json'],
      },
      title: i18n.t('accounts.selectBackup'),
    });
    if (!fileUris || fileUris.length === 0) return;

    const selectedPath = fileUris[0].fsPath;
    const rawContent = fs.readFileSync(selectedPath, 'utf-8');

    if (!isAntigravityBackupContent(rawContent)) {
      const tokenList = parseUniversalTokenList(rawContent);
      if (tokenList.entries.length > 0) {
        await importParsedTokenEntries(deps, tokenList.entries);
        return;
      }
    }

    deps.postLoading(i18n.t('accounts.verifyingFile'));
    const payload = await readAndValidateBackupFile(selectedPath, deps.postLoading);
    if (!payload) return;

    deps.postLoading(null);
    await persistImportedAccounts(deps, payload.accounts, true);
  } catch (error: any) {
    deps.postLoading(null);
    logger.error('Import failed', error);
    vscode.window.showErrorMessage(i18n.t('accounts.importFailed', { error: error.message }));
  }
}

async function promptAndImportTokenFile(deps: AccountImportDeps): Promise<void> {
  const logger = Logger.getInstance();
  const i18n = I18nService.getInstance();

  try {
    const fileUris = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: {
        'Token Lists': ['json', 'csv', 'txt'],
        'All Files': ['*'],
      },
      title: i18n.t('accounts.selectTokenFile'),
    });
    if (!fileUris || fileUris.length === 0) return;

    const rawContent = fs.readFileSync(fileUris[0].fsPath, 'utf-8');
    const parsed = parseUniversalTokenList(rawContent);
    if (parsed.entries.length === 0) {
      vscode.window.showWarningMessage(i18n.t('accounts.noTokensFound'));
      return;
    }

    await importParsedTokenEntries(deps, parsed.entries);
  } catch (error: any) {
    deps.postLoading(null);
    logger.error('Token file import failed', error);
    vscode.window.showErrorMessage(i18n.t('accounts.importFailed', { error: error.message }));
  }
}

async function promptAndImportPastedTokens(deps: AccountImportDeps): Promise<void> {
  const i18n = I18nService.getInstance();
  const raw = await vscode.window.showInputBox({
    prompt: i18n.t('accounts.pasteTokensPrompt'),
    placeHolder: i18n.t('accounts.pasteTokensPlaceholder'),
    ignoreFocusOut: true,
  });
  if (!raw || !raw.trim()) return;

  const parsed = parseUniversalTokenList(raw);
  if (parsed.entries.length === 0) {
    vscode.window.showWarningMessage(i18n.t('accounts.noTokensFound'));
    return;
  }

  await importParsedTokenEntries(deps, parsed.entries);
}

/**
 * Converts parsed universal token entries into full `ExportedAccount` records,
 * resolving missing emails via Google OAuth when only a bare refresh token was supplied.
 */
async function importParsedTokenEntries(
  deps: AccountImportDeps,
  entries: ParsedTokenEntry[]
): Promise<void> {
  const logger = Logger.getInstance();
  const i18n = I18nService.getInstance();
  const authService = new AuthService();

  const resolved: ExportedAccount[] = [];
  let failedCount = 0;

  if (entries.some(e => !e.email)) {
    deps.postLoading(i18n.t('accounts.resolvingTokens', { count: entries.length }));
  }

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    let email = entry.email;
    let name = entry.alias || (email ? email.split('@')[0] : '');
    let avatarUrl: string | undefined;
    let accessToken = entry.accessToken || 'pending_refresh';
    let expiresAt = entry.accessToken ? (entry.expiresAt || 0) : 0;

    if (!email) {
      try {
        const refreshed = await authService.refreshAccessToken(entry.refreshToken);
        const profile = await authService.fetchUserProfile(refreshed.accessToken);
        email = profile.email;
        name = entry.alias || profile.name;
        avatarUrl = profile.picture;
        accessToken = refreshed.accessToken;
        expiresAt = Math.floor(Date.now() / 1000) + (refreshed.expiresIn || 3600);
      } catch (err: any) {
        logger.warn(`[TokenImport] Could not resolve email for token #${i + 1}: ${err.message}`);
        failedCount++;
        continue;
      }

      if (i < entries.length - 1) {
        await new Promise(r => setTimeout(r, TOKEN_RESOLVE_DELAY_MS));
      }
    }

    const account: Account = {
      email,
      name: name || email.split('@')[0],
      alias: entry.alias,
      avatarUrl,
      projectId: entry.projectId,
      plan: AccountPlan.UNKNOWN,
      status: AccountStatus.ACTIVE,
      balances: {},
      addedAt: new Date().toISOString(),
      isActive: false,
      hasDeviceProfile: true,
    };

    resolved.push({
      email,
      account,
      tokens: { accessToken, refreshToken: entry.refreshToken, expiresAt },
      deviceProfile: generateDeviceProfile(),
    });
  }

  deps.postLoading(null);

  if (resolved.length === 0) {
    vscode.window.showErrorMessage(i18n.t('accounts.noTokensFound'));
    return;
  }

  await persistImportedAccounts(deps, resolved, false, failedCount);
}
