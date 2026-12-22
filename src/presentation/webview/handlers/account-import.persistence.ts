/**
 * Account Import Persistence
 *
 * Saves validated/resolved account entries into repository SecretStorage and
 * globalState, respecting destination workflow selection and deduplication.
 */

import * as vscode from 'vscode';
import { IAccountRepository } from '../../../core/domain/repositories/account.repository';
import { Logger } from '../../../core/utils/logger';
import { AccountService } from '../../../features/accounts/account.service';
import { I18nService } from '../../../i18n/i18n.service';
import { ExportedAccount } from './account-backup.parser';
import { pickImportWorkflowTarget } from './workflow-actions.handler';

export interface AccountImportDeps {
  accountRepo: IAccountRepository;
  accountService: AccountService;
  postLoading: (text: string | null) => void;
  refreshUi: () => Promise<void>;
}

/**
 * Prompts for destination workflow, stores new accounts, refreshes UI,
 * and schedules a safe background balance refresh.
 */
export async function persistImportedAccounts(
  deps: AccountImportDeps,
  entries: ExportedAccount[],
  checkBackupWorkflows: boolean,
  failedResolveCount: number = 0
): Promise<void> {
  const logger = Logger.getInstance();
  const i18n = I18nService.getInstance();

  const existingWorkflows = await deps.accountRepo.getWorkflows();
  const localWfIds = new Set(existingWorkflows.map(w => w.id));
  const backupHasKnownWorkflows = checkBackupWorkflows && entries.some(
    entry => !!entry.account.workflow && localWfIds.has(entry.account.workflow)
  );

  const importChoice = await pickImportWorkflowTarget(
    deps.accountRepo,
    entries.length,
    backupHasKnownWorkflows
  );
  if (!importChoice) return;

  const targetWorkflowId = importChoice.mode === 'workflow' ? importChoice.workflowId : undefined;
  deps.postLoading(i18n.t('accounts.importingAccounts'));

  const existingAccounts = await deps.accountRepo.getAllAccounts();
  const existingByEmail = new Map(existingAccounts.map(a => [a.email.toLowerCase(), a]));

  let importedCount = 0;
  let skippedCount = 0;
  let movedExistingCount = 0;

  for (const entry of entries) {
    const existingMatch = existingByEmail.get(entry.email.toLowerCase());
    if (existingMatch) {
      if (importChoice.mode === 'workflow' && targetWorkflowId && existingMatch.workflow !== targetWorkflowId) {
        await deps.accountRepo.updateAccount(existingMatch.email, { workflow: targetWorkflowId });
        movedExistingCount++;
        logger.info(`Import: Assigned existing account ${existingMatch.email} to workflow ${targetWorkflowId}.`);
      } else {
        logger.info(`Import: Skipping ${entry.email} (already exists).`);
        skippedCount++;
      }
      continue;
    }

    const finalWorkflow = importChoice.mode === 'keep'
      ? (entry.account.workflow && localWfIds.has(entry.account.workflow) ? entry.account.workflow : undefined)
      : targetWorkflowId;

    await deps.accountRepo.saveAccount({
      email: entry.account.email,
      name: entry.account.name,
      avatarUrl: entry.account.avatarUrl,
      projectId: entry.account.projectId,
      accessToken: entry.tokens.accessToken,
      refreshToken: entry.tokens.refreshToken,
      expiresAt: entry.tokens.expiresAt,
      workflow: finalWorkflow,
    });

    await deps.accountRepo.updateAccount(entry.email, {
      balances: entry.account.balances || {},
      plan: entry.account.plan,
      planLabel: entry.account.planLabel,
      status: entry.account.status,
      alias: entry.account.alias,
      hasDeviceProfile: !!entry.deviceProfile,
      workflow: finalWorkflow,
    });

    if (entry.deviceProfile) {
      await deps.accountRepo.storeDeviceProfile(entry.email, entry.deviceProfile);
    }

    importedCount++;
    logger.info(`Import: Added ${entry.email}.`);
  }

  if (targetWorkflowId) {
    await deps.accountRepo.setActiveWorkflowId(targetWorkflowId);
  }

  deps.postLoading(null);

  let msg = i18n.t('accounts.importSuccess', { count: importedCount });
  if (movedExistingCount > 0) {
    msg += i18n.t('workflows.importMovedExisting', { count: movedExistingCount });
  }
  if (skippedCount > 0) {
    msg += i18n.t('accounts.importSkipped', { count: skippedCount });
  }
  if (failedResolveCount > 0) {
    msg += i18n.t('accounts.importResolveFailed', { count: failedResolveCount });
  }
  vscode.window.showInformationMessage(msg);

  deps.accountService.emitAccountsChanged();
  await deps.refreshUi();

  if (importedCount > 0) {
    logger.info('Starting silent balance refresh for imported accounts...');
    deps.accountService.refreshBalancesWorkflow(false).catch(() => {});
  }
}
