/**
 * Chat Resume Utilities
 *
 * Detects active AI conversations across workspaces/WAL/transcripts and coordinates
 * multi-window session restoration after account rotation.
 */

import * as fs from 'fs';
import * as path from 'path';
import { Logger } from './logger';
import {
  getDataRoots,
  normalizeWorkspacePath,
  getCurrentWorkspacePath,
  conversationBelongsToWorkspace,
  checkConversationExists,
  getConversationWalMtimeMs,
  hasRecentWalQuotaError
} from './chat-wal.utils';
import { inspectTranscriptTail, isRunStillOpen } from './chat-transcript.utils';
import { ChatPeerUtils, PendingResumeData } from './chat-peer.utils';
import { executePendingChatResume } from './chat-command-runner.utils';

export { PendingResumeData } from './chat-peer.utils';

export interface RecentChatActivityResult {
  wasWorking: boolean;
  isQuotaError: boolean;
  elapsedSec: number;
  conversationId?: string;
  activeModel?: string;
  errorSignature?: string;
  errorTimestampMs?: number;
  transcriptMtimeMs?: number;
  lastActivityMs: number;
}

export interface BuildSessionsOptions {
  prompt: string;
  targetEmail: string;
  reason: 'depleted' | 'manual';
  timeoutSec?: number;
  forceWorkingConversationId?: string;
  forceChatResume?: boolean;
}

export class ChatResumeUtils {
  static isRunStillOpen = isRunStillOpen;
  static windowTarget = ChatPeerUtils.windowTarget.bind(ChatPeerUtils);
  static registerWindowPeer = ChatPeerUtils.registerWindowPeer.bind(ChatPeerUtils);
  static collectWindowTargets = ChatPeerUtils.collectWindowTargets.bind(ChatPeerUtils);
  static savePendingSessions = ChatPeerUtils.savePendingSessions.bind(ChatPeerUtils);
  static claimPendingResumeForWorkspace = ChatPeerUtils.claimPendingResumeForWorkspace.bind(ChatPeerUtils);
  static executePendingResume = executePendingChatResume;

  static savePendingResume(storageDir: string, data: PendingResumeData): void {
    ChatPeerUtils.savePendingSessions(storageDir, [data]);
  }

  static getPendingResume(storageDir: string): PendingResumeData | null {
    const sessions = ChatPeerUtils.readPendingSessions(storageDir);
    return sessions.length > 0 ? sessions[0] : null;
  }

  static readAndClearPendingResume(storageDir: string): PendingResumeData | null {
    const session = ChatPeerUtils.claimPendingResumeForWorkspace(storageDir);
    if (!session) {
      Logger.getInstance().info('[ChatResume] No pending resume marker for this window.');
    }
    return session;
  }

  static detectRecentChatActivity(timeoutSec: number = 90, workspaceOverride?: string | null): RecentChatActivityResult {
    const empty: RecentChatActivityResult = {
      wasWorking: false,
      isQuotaError: false,
      elapsedSec: Infinity,
      lastActivityMs: 0
    };
    try {
      const candidates: Array<{ mtime: number; transcriptMtime: number; walMtime: number; id: string; transcript: string }> = [];

      for (const root of getDataRoots()) {
        const brainDir = path.join(root, 'brain');
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(brainDir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name === 'tempmediaStorage') {
            continue;
          }
          const transcriptPath = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
          try {
            const stat = fs.statSync(transcriptPath);
            const walMtime = getConversationWalMtimeMs(entry.name);
            candidates.push({
              mtime: Math.max(stat.mtimeMs, walMtime),
              transcriptMtime: stat.mtimeMs,
              walMtime,
              id: entry.name,
              transcript: transcriptPath
            });
          } catch {
            // transcript not created yet
          }
        }
      }

      if (candidates.length === 0) {
        return empty;
      }
      candidates.sort((a, b) => b.mtime - a.mtime);

      const explicit = workspaceOverride !== undefined && workspaceOverride !== null;
      const workspace = explicit ? normalizeWorkspacePath(workspaceOverride as string) : getCurrentWorkspacePath();
      const fresh = candidates.filter(c => Date.now() - c.mtime <= 45 * 60_000);
      const pool = fresh.length > 0 ? fresh : candidates;
      const chosen = (workspace && pool.find(c => conversationBelongsToWorkspace(c.id, workspace))) || pool[0];

      const latestMtime = chosen.mtime;
      const belongs = workspace ? conversationBelongsToWorkspace(chosen.id, workspace) : true;
      const latestConversationId: string | undefined = belongs ? chosen.id : undefined;

      if (!belongs) {
        Logger.getInstance().info(`[ChatResume] Newest conversation ${chosen.id} belongs to another workspace.`);
        if (explicit) {
          return empty;
        }
      }

      const now = Date.now();
      const elapsedSec = Math.max(0, Math.round((now - latestMtime) / 1000));
      const tail = inspectTranscriptTail(chosen.transcript);

      const walWindowMs = Math.max(120_000, timeoutSec * 1000);
      let isQuotaError = tail.isQuotaError;
      let errorSignature = tail.errorSignature ? `${chosen.id}:${tail.errorSignature}` : undefined;
      if (!isQuotaError && now - chosen.walMtime <= walWindowMs) {
        const walCheck = hasRecentWalQuotaError(chosen.id, walWindowMs);
        if (walCheck.found) {
          isQuotaError = true;
          errorSignature = walCheck.signature;
        }
      }

      const recentlyActive = now - latestMtime <= Math.max(10 * 60_000, timeoutSec * 1000);
      const walAheadOfTranscript =
        chosen.walMtime > chosen.transcriptMtime + 1500 && now - chosen.walMtime <= timeoutSec * 1000;
      const wasWorking = (isQuotaError && recentlyActive) || (tail.runStillOpen && recentlyActive) || walAheadOfTranscript;

      Logger.getInstance().debug(
        `[ChatResume] Activity: conv=${latestConversationId || '-'}, model=${tail.lastModel || '-'}, elapsed=${elapsedSec}s, isQuotaError=${isQuotaError}, runStillOpen=${tail.runStillOpen}, walAhead=${walAheadOfTranscript}, wasWorking=${wasWorking}`
      );

      return {
        wasWorking,
        isQuotaError,
        elapsedSec,
        conversationId: latestConversationId,
        activeModel: tail.lastModel,
        errorSignature,
        errorTimestampMs: tail.errorTimestampMs,
        transcriptMtimeMs: chosen.transcriptMtime,
        lastActivityMs: latestMtime
      };
    } catch (err: unknown) {
      Logger.getInstance().debug('[ChatResume] Error detecting chat activity', err);
      return empty;
    }
  }

  static buildSessionsForOpenWindows(storageDir: string, options: BuildSessionsOptions): PendingResumeData[] {
    const targets = ChatPeerUtils.collectWindowTargets(storageDir);
    const now = Date.now();
    const effectiveTargets: Array<string | undefined> = targets.length > 0 ? targets : [undefined];

    return effectiveTargets.map(target => {
      const workspaceForChats = target && target.toLowerCase().endsWith('.code-workspace') ? path.dirname(target) : target;
      const activity = this.detectRecentChatActivity(options.timeoutSec ?? 90, workspaceForChats);
      const conversationId =
        activity.conversationId || (effectiveTargets.length === 1 ? options.forceWorkingConversationId : undefined);
      const forcedMatch =
        options.reason === 'depleted' &&
        (!!options.forceChatResume || (!!options.forceWorkingConversationId && conversationId === options.forceWorkingConversationId));
      const wasWorking = options.reason === 'depleted' && (activity.wasWorking || activity.isQuotaError || forcedMatch);
      return {
        reason: options.reason,
        wasWorking,
        prompt: options.prompt,
        targetEmail: options.targetEmail,
        timestamp: now,
        conversationId,
        workspace: target,
        activeModel: activity.activeModel
      };
    });
  }

  static activeConversationId(maxAgeMs: number = 45 * 60_000): string | undefined {
    try {
      const workspace = getCurrentWorkspacePath();
      const now = Date.now();
      const candidates: Array<{ id: string; live: number }> = [];

      for (const root of getDataRoots()) {
        const convDir = path.join(root, 'conversations');
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(convDir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          if (!entry.isFile() || !entry.name.endsWith('.db')) {
            continue;
          }
          const id = entry.name.slice(0, -'.db'.length);
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
            continue;
          }
          const live = getConversationWalMtimeMs(id);
          if (live > 0 && now - live <= maxAgeMs) {
            candidates.push({ id, live });
          }
        }
      }

      candidates.sort((a, b) => b.live - a.live);
      for (const candidate of candidates) {
        if (conversationBelongsToWorkspace(candidate.id, workspace ?? '')) {
          return candidate.id;
        }
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  static conversationExists(id?: string): boolean {
    return checkConversationExists(id);
  }
}
