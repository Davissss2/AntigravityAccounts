/**
 * Disk Storage for Auto-Rotate Guard
 *
 * Atomically persists rotation history, cooldowns, handled chat error signatures,
 * cross-window locks, and circuit-breaker state to `<storageDir>/.auto-rotate-guard.json`.
 */

import * as fs from 'fs';
import * as path from 'path';
import { Logger } from '../../core/utils/logger';

const GUARD_FILENAME = '.auto-rotate-guard.json';
export const SWITCH_LOCK_TTL_MS = 60_000;
const HISTORY_RETENTION_MS = 20 * 60_000;
export const MAX_HANDLED_SIGNATURES = 40;

export interface RotationRecord {
  at: number;
  fromEmail: string;
  toEmail: string;
  modelKey: string;
  trigger: string;
}

export interface CooldownEntry {
  email: string;
  modelKey: string;
  until: number;
}

export interface SwitchLock {
  pid: number;
  startedAt: number;
  fromEmail: string;
}

export interface GuardDiskState {
  version: number;
  recentRotations: RotationRecord[];
  cooldowns: CooldownEntry[];
  handledSignatures: string[];
  inProgressSwitch?: SwitchLock | null;
  pausedUntil?: number;
  pauseReason?: string;
  pauseNotifiedAt?: number;
}

export function createEmptyGuardState(): GuardDiskState {
  return {
    version: 1,
    recentRotations: [],
    cooldowns: [],
    handledSignatures: [],
    inProgressSwitch: null
  };
}

export function readGuardStateFromDisk(
  storageDir: string | null,
  fallbackState: GuardDiskState,
  memoryHandledSignatures: Set<string>
): GuardDiskState {
  const filePath = storageDir ? path.join(storageDir, GUARD_FILENAME) : null;
  const now = Date.now();
  let parsed: Partial<GuardDiskState> | null = null;

  if (filePath) {
    try {
      if (fs.existsSync(filePath)) {
        parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<GuardDiskState>;
      }
    } catch {
      parsed = null;
    }
  }

  const base = parsed && typeof parsed === 'object' ? parsed : fallbackState;
  const recentRotations = Array.isArray(base.recentRotations)
    ? base.recentRotations.filter(
        r => r && typeof r.at === 'number' && now - r.at <= HISTORY_RETENTION_MS
      )
    : [];
  const cooldowns = Array.isArray(base.cooldowns)
    ? base.cooldowns.filter(
        c => c && typeof c.email === 'string' && typeof c.until === 'number' && c.until > now
      )
    : [];
  const handledSet = new Set<string>([
    ...(Array.isArray(base.handledSignatures)
      ? base.handledSignatures.filter(s => typeof s === 'string')
      : []),
    ...memoryHandledSignatures
  ]);
  const lock =
    base.inProgressSwitch &&
    typeof base.inProgressSwitch.startedAt === 'number' &&
    now - base.inProgressSwitch.startedAt <= SWITCH_LOCK_TTL_MS
      ? base.inProgressSwitch
      : null;

  const pausedUntil =
    typeof base.pausedUntil === 'number' && base.pausedUntil > now ? base.pausedUntil : undefined;

  return {
    version: 1,
    recentRotations,
    cooldowns,
    handledSignatures: [...handledSet].slice(-MAX_HANDLED_SIGNATURES),
    inProgressSwitch: lock,
    pausedUntil,
    pauseReason: pausedUntil ? base.pauseReason : undefined,
    pauseNotifiedAt: pausedUntil ? base.pauseNotifiedAt : undefined
  };
}

export function writeGuardStateToDisk(storageDir: string | null, state: GuardDiskState): void {
  if (!storageDir) {
    return;
  }
  const filePath = path.join(storageDir, GUARD_FILENAME);
  try {
    if (!fs.existsSync(storageDir)) {
      fs.mkdirSync(storageDir, { recursive: true });
    }
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err: unknown) {
    Logger.getInstance().debug('[AutoRotateGuard] Failed to persist guard state', err);
  }
}
