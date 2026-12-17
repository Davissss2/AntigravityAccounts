/**
 * Status Bar Provider
 * 
 * Manages the VS Code status bar item for the extension.
 * Displays the currently active account and its credit balance.
 * Provides a quick click action to switch accounts.
 */

import * as vscode from 'vscode';
import { IAccountRepository } from '../../core/domain/repositories/account.repository';
import { I18nService } from '../../i18n/i18n.service';
import { AccountStatus } from '../../core/domain/models/account.model';
import { AccountService } from '../../features/accounts/account.service';
import { getModelBalanceEntry } from '../../core/utils/model.utils';
import { isEmailMatch } from '../../core/utils/account.utils';
import { ExtensionConfig } from '../../core/config/extension.config';
import { parseAccountBalances } from '../webview/utils/account-card-balances.utils';

export class StatusBarProvider implements vscode.Disposable {
  private statusBarItem: vscode.StatusBarItem;

  constructor(
    private accountRepo: IAccountRepository,
    private accountService: AccountService
  ) {
    // Create item aligned to the right, priority 100 (pushes it to the far right)
    this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.statusBarItem.command = 'antigravity-account.switchAccount';
    
    // Perform initial render
    this.update();
  }

  /**
   * Refreshes the status bar display based on the current active account.
   */
  async update(): Promise<void> {
    const activeEmail = await this.accountService.getActiveAntigravityEmail();
    const i18n = I18nService.getInstance();

    if (activeEmail === undefined) {
      // Database read error, preserve current status bar state
      return;
    }

    if (!activeEmail) {
      this.statusBarItem.text = `$(account) ${i18n.t('statusBar.noAccount')}`;
      this.statusBarItem.tooltip = i18n.t('statusBar.tooltip');
      this.statusBarItem.backgroundColor = undefined;
      this.statusBarItem.show();
      return;
    }

    const activeAccount = (await this.accountRepo.getAllAccounts()).find(
      a => isEmailMatch(a.email, activeEmail)
    ) || null;
    if (!activeAccount) {
      this.statusBarItem.text = `$(account) ${activeEmail}`;
      this.statusBarItem.tooltip = i18n.t('statusBar.tooltip');
      this.statusBarItem.backgroundColor = undefined;
      this.statusBarItem.show();
      return;
    }

    // Build the display text: e.g., 🔄 ahmed@gmail.com | 💰 150/100/20
    const displayName = activeAccount.alias || activeAccount.email.split('@')[0];
    
    // Apply the same real-model filtering pipeline used in the main UI
    const { processedModels: models, creditBalances: credits } = parseAccountBalances(activeAccount.balances);

    const preferredModel = await this.accountRepo.getPreferredModel();
    let preferredEntry: { key: string; value: number; resetTime?: string } | null = null;
    if (preferredModel && activeAccount.balances) {
      preferredEntry = getModelBalanceEntry(activeAccount.balances, preferredModel);
    }

    // Build short credits text for the status bar
    let creditsText = '?';
    if (preferredEntry) {
      creditsText = `${preferredEntry.key}: ${preferredEntry.value}%`;
      if (credits.length > 0) {
        creditsText += ` | 💳 ${credits.map(c => c.value).join('/')}`;
      }
    } else if (models.length > 0 || credits.length > 0) {
      const allValues = [
        ...credits.map(c => c.value),
        ...models.map(m => m.value),
      ];
      creditsText = allValues.map(v => v.toLocaleString()).join('/');
    }
    
    const config = ExtensionConfig.getInstance();
    const autoRotateOn = config.isAutoRotateEnabled();
    const autoResumeOn = config.isAutoResumeChatEnabled();
    const rotateBadge = autoRotateOn ? ' $(sync)' : '';
    this.statusBarItem.text = `$(hubot) ${displayName} | ${creditsText}${rotateBadge}`;
    
    // Build detailed tooltip with filtered models and credits
    let balancesTooltip = 'No balance data';
    if (models.length > 0 || credits.length > 0) {
      const lines: string[] = [];
      for (const c of credits) {
        lines.push(`${c.key}: ${c.value.toLocaleString()}`);
      }
      for (const m of models) {
        let resetInfo = '';
        if (m.resetTime) {
          const parsedDate = new Date(m.resetTime);
          if (!isNaN(parsedDate.getTime())) {
            resetInfo = ` (reset: ${parsedDate.toLocaleDateString()})`;
          }
        }
        lines.push(`${m.key}: ${m.value}%${resetInfo}`);
      }
      balancesTooltip = lines.join('\n');
    }

    const autoStatusLine = `Auto-Rotate: ${autoRotateOn ? 'ON' : 'OFF'} | Auto-Resume Chat: ${autoResumeOn ? 'ON' : 'OFF'}`;
    this.statusBarItem.tooltip = `${activeAccount.email}\n${balancesTooltip}\n${autoStatusLine}\n\n${i18n.t('statusBar.tooltip')}`;

    // Apply color coding based on health status
    if (
      activeAccount.status === AccountStatus.DEPLETED
      || activeAccount.status === AccountStatus.ERROR
      || activeAccount.status === AccountStatus.TOKEN_EXPIRED
      || activeAccount.status === AccountStatus.SCOPE_MISSING
      || activeAccount.status === AccountStatus.INELIGIBLE
    ) {
      this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    } else if (activeAccount.status === AccountStatus.LOW_BALANCE) {
      this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    } else {
      this.statusBarItem.backgroundColor = undefined; // Use default VS Code theme color
    }

    this.statusBarItem.show();
  }

  /**
   * Cleans up the UI element when the extension is deactivated.
   */
  dispose() {
    this.statusBarItem.dispose();
  }
}

