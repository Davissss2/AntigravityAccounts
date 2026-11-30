/**
 * Chat Command Runner Utilities
 * Executes Antigravity IDE chat commands with resilient iframe/RPC startup retries
 * and post-send WAL activity verification.
 */

import * as vscode from 'vscode';
import { Logger } from './logger';
import { ExtensionConfig } from '../config/extension.config';
import { PendingResumeData } from './chat-peer.utils';
import { checkConversationExists, getConversationLastActivityMs } from './chat-wal.utils';

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function commandExists(id: string): Promise<boolean> {
  try {
    const commands = await vscode.commands.getCommands(true);
    return Array.isArray(commands) && commands.includes(id);
  } catch {
    return false;
  }
}

async function runIfAvailable(id: string, ...args: unknown[]): Promise<boolean> {
  if (!(await commandExists(id))) {
    Logger.getInstance().warn(`[ChatResume] Command "${id}" is not registered in this Antigravity build; skipped.`);
    return false;
  }
  await vscode.commands.executeCommand(id, ...args);
  return true;
}

function isRetryableIframeError(err: unknown): boolean {
  const anyErr = err as { rawMessage?: string; message?: string; code?: number } | null;
  const msg = `${anyErr?.rawMessage || ''} ${anyErr?.message || ''} ${String(err || '')}`.toLowerCase();
  return (
    msg.includes('not implemented') ||
    msg.includes('not_found') ||
    msg.includes('lexical editor') ||
    msg.includes('timeout') ||
    msg.includes('unavailable') ||
    msg.includes('not ready') ||
    msg.includes('webview') ||
    msg.includes('disconnected') ||
    msg.includes('no main instance') ||
    msg.includes('server not') ||
    msg.includes('econnrefused') ||
    msg.includes('channel closed') ||
    msg.includes('deadline') ||
    anyErr?.code === 5
  );
}

async function runWithRetry(id: string, args: unknown[], maxAttempts: number, delayMs: number): Promise<boolean> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (await runIfAvailable(id, ...args)) {
        return true;
      }
      if (attempt < maxAttempts) {
        await wait(delayMs);
      }
    } catch (err: unknown) {
      if (!isRetryableIframeError(err) || attempt === maxAttempts) {
        throw err;
      }
      Logger.getInstance().debug(`[ChatResume] "${id}" not ready (attempt ${attempt}/${maxAttempts}), retrying...`);
      await wait(delayMs);
    }
  }
  return false;
}

export async function executePendingChatResume(data: PendingResumeData): Promise<void> {
  const config = ExtensionConfig.getInstance();
  if (!config.isAutoResumeChatEnabled()) {
    Logger.getInstance().info('[ChatResume] Auto-resume disabled by configuration; nothing to do.');
    return;
  }

  try {
    const agy =
      vscode.extensions.getExtension('google.google-antigravity') ||
      vscode.extensions.getExtension('google.antigravity');
    if (agy && !agy.isActive) {
      await Promise.race([agy.activate(), wait(25000)]).catch(() => undefined);
    }
    await wait(4500);

    try {
      if (await runWithRetry('antigravity.panel.focus', [], 4, 1500)) {
        Logger.getInstance().info('[ChatResume] Agent panel focused.');
      }
    } catch (focusErr) {
      Logger.getInstance().debug('[ChatResume] antigravity.panel.focus failed', focusErr);
    }
    await wait(1200);

    if (data.conversationId && checkConversationExists(data.conversationId)) {
      try {
        const opened = await runWithRetry('antigravity.openConversation', [data.conversationId], 8, 2000);
        if (opened) {
          Logger.getInstance().info(`[ChatResume] Reopened conversation ${data.conversationId}.`);
        }
      } catch (openErr) {
        Logger.getInstance().warn('[ChatResume] antigravity.openConversation failed', openErr);
      }
      await wait(1800);
    } else {
      Logger.getInstance().info('[ChatResume] No verified conversation to reopen; keeping the panel as is.');
    }

    if (data.reason === 'depleted' && data.wasWorking && data.prompt) {
      try {
        const beforeSendMs = getConversationLastActivityMs(data.conversationId);
        const wrote = await runWithRetry('antigravity.addContext', [data.prompt], 10, 2500);
        await wait(900);
        let sent = wrote ? await runWithRetry('antigravity.triggerSend', [], 5, 1800) : false;

        // Verify conversation activity advanced; retry triggerSend once without duplicating context
        if (sent && data.conversationId) {
          await wait(3500);
          const afterSendMs = getConversationLastActivityMs(data.conversationId);
          if (afterSendMs <= beforeSendMs) {
            Logger.getInstance().info('[ChatResume] Conversation did not advance after first send; retrying triggerSend once...');
            await runIfAvailable('antigravity.panel.focus').catch(() => false);
            await wait(600);
            sent = await runWithRetry('antigravity.triggerSend', [], 3, 1800);
          }
        }

        if (sent) {
          Logger.getInstance().info(`[ChatResume] Wrote "${data.prompt}" and sent it to the interrupted agent.`);
        } else {
          Logger.getInstance().warn('[ChatResume] Could not resume the interrupted agent: chat commands unavailable.');
        }
      } catch (sendErr) {
        Logger.getInstance().warn('[ChatResume] Could not resume the interrupted agent', sendErr);
      }
    } else {
      Logger.getInstance().info(
        `[ChatResume] Conversation reopened without sending (reason=${data.reason}, wasWorking=${data.wasWorking}).`
      );
    }
  } catch (err: unknown) {
    Logger.getInstance().error('[ChatResume] Error executing pending chat resume', err);
  }
}
