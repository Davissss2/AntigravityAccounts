/**
 * Antigravity Backup File Parser
 *
 * Decodes and validates Antigravity Account backup files:
 *   - v2 encrypted AES-256-GCM JSON envelope
 *   - v1 legacy plain JSON or Base64-encoded JSON
 */

import * as fs from 'fs';
import * as vscode from 'vscode';
import { Account, AccountTokens } from '../../../core/domain/models/account.model';
import { DeviceProfile } from '../../../core/domain/models/device-profile.model';
import { CryptoUtils } from '../../../core/utils/crypto.utils';
import { I18nService } from '../../../i18n/i18n.service';

export interface ExportedAccount {
  email: string;
  account: Account;
  tokens: AccountTokens;
  deviceProfile: DeviceProfile | null;
}

export interface ExportPayload {
  _format: 'antigravity-hub-backup';
  _version: 2;
  exportedAt: string;
  accounts: ExportedAccount[];
}

export interface EncryptedEnvelope {
  _format: 'antigravity-hub-backup';
  _version: 2;
  encrypted: string;
}

export interface LegacyExportPayload {
  _format: 'antigravity-hub-backup';
  _version: 1;
  exportedAt: string;
  accounts: ExportedAccount[];
}

/**
 * Detects whether a raw text payload looks like an Antigravity Account backup.
 */
export function isAntigravityBackupContent(rawContent: string): boolean {
  try {
    const parsed = JSON.parse(rawContent);
    if (parsed && parsed._format === 'antigravity-hub-backup') {
      return true;
    }
  } catch {
    try {
      const decoded = Buffer.from(rawContent.trim(), 'base64').toString('utf-8');
      const parsed = JSON.parse(decoded);
      if (parsed && parsed._format === 'antigravity-hub-backup') {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Reads, decodes (prompting for password if v2 encrypted), and validates a backup file.
 * Returns null if cancelled or invalid (user feedback is shown via VS Code notifications).
 */
export async function readAndValidateBackupFile(
  filePath: string,
  postLoading: (text: string | null) => void
): Promise<ExportPayload | null> {
  const i18n = I18nService.getInstance();
  const rawContent = fs.readFileSync(filePath, 'utf-8');
  const payload = await decodeRawBackup(rawContent, i18n, postLoading);
  if (!payload) return null;

  if (
    payload._format !== 'antigravity-hub-backup' ||
    !Array.isArray(payload.accounts) ||
    payload.accounts.length === 0
  ) {
    postLoading(null);
    vscode.window.showErrorMessage(i18n.t('accounts.noBackupData'));
    return null;
  }

  for (const entry of payload.accounts) {
    if (
      !entry.email ||
      !entry.account ||
      !entry.tokens ||
      !entry.tokens.accessToken ||
      !entry.tokens.refreshToken
    ) {
      postLoading(null);
      vscode.window.showErrorMessage(
        i18n.t('accounts.incompleteAccount', { email: entry.email || i18n.t('webview.unspecified') })
      );
      return null;
    }
  }

  return payload;
}

async function decodeRawBackup(
  rawContent: string,
  i18n: I18nService,
  postLoading: (text: string | null) => void
): Promise<ExportPayload | null> {
  try {
    const parsed = JSON.parse(rawContent);

    if (parsed._format === 'antigravity-hub-backup' && parsed._version === 2 && parsed.encrypted) {
      const password = await vscode.window.showInputBox({
        prompt: i18n.t('accounts.importPasswordPrompt'),
        password: true,
        placeHolder: i18n.t('accounts.importPasswordPlaceholder'),
      });
      if (!password) {
        postLoading(null);
        return null;
      }

      try {
        return JSON.parse(CryptoUtils.decryptWithPassword(parsed.encrypted, password));
      } catch {
        postLoading(null);
        vscode.window.showErrorMessage(i18n.t('accounts.wrongPassword'));
        return null;
      }
    }

    if (parsed._format === 'antigravity-hub-backup' && parsed._version === 1) {
      vscode.window.showWarningMessage(i18n.t('accounts.legacyFormatWarning'));
      const payload = parsed as ExportPayload;
      (payload as any)._version = 2;
      return payload;
    }

    throw new Error('Unknown format');
  } catch {
    try {
      const jsonStr = Buffer.from(rawContent, 'base64').toString('utf-8');
      const legacyPayload = JSON.parse(jsonStr) as LegacyExportPayload;
      if (legacyPayload._format === 'antigravity-hub-backup' && legacyPayload._version === 1) {
        vscode.window.showWarningMessage(i18n.t('accounts.legacyFormatWarning'));
        return legacyPayload as unknown as ExportPayload;
      }
    } catch {
      // Fall through to invalidFile error
    }

    postLoading(null);
    vscode.window.showErrorMessage(i18n.t('accounts.invalidFile'));
    return null;
  }
}
