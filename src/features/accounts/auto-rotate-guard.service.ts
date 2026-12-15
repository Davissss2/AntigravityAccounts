/**
 * Auto-Rotate Guard Service (Circuit Breaker & Cross-Restart Protection)
 *
 * Prevents infinite account-switching restart loops across cold boots, restarts,
 * and multiple open windows using disk-backed state (`auto-rotate-guard.storage.ts`).
 */

import { normalizeModelKey } from '../../core/utils/model.utils';
import { Logger } from '../../core/utils/logger';
import {
  GuardDiskState,
  MAX_HANDLED_SIGNATURES,
  SWITCH_LOCK_TTL_MS,
  createEmptyGuardState,
  readGuardStateFromDisk,
  writeGuardStateToDisk
} from './auto-rotate-guard.storage';

const STARTUP_GRACE_MS = 20_000;
const POST_ROTATION_GRACE_MS = 45_000;
const DEFAULT_COOLDOWN_MS = 10 * 60_000;
const SHORT_WINDOW_MS = 3 * 60_000;
const SHORT_WINDOW_MAX_ROTATIONS = 2;
const LONG_WINDOW_MS = 15 * 60_000;
const LONG_WINDOW_MAX_ROTATIONS = 4;
const STUCK_SWITCH_WINDOW_MS = 5 * 60_000;
const BREAKER_PAUSE_MS = 15 * 60_000;

export interface GuardDecision {
  allowed: boolean;
  reason?:
    | 'startup-grace'
    | 'post-rotation-grace'
    | 'switch-in-progress'
    | 'circuit-breaker';
  detail?: string;
  shouldNotify?: boolean;
}

export class AutoRotateGuardService {
  private static instance: AutoRotateGuardService;
  private storageDir: string | null = null;
  private activatedAt: number = Date.now();
  private memoryHandledSignatures = new Set<string>();
  private memoryState: GuardDiskState = createEmptyGuardState();

  private constructor() {}

  static getInstance(): AutoRotateGuardService {
    if (!AutoRotateGuardService.instance) {
      AutoRotateGuardService.instance = new AutoRotateGuardService();
    }
    return AutoRotateGuardService.instance;
  }

  initialize(storageDir: string): void {
    this.storageDir = storageDir;
    this.activatedAt = Date.now();
    this.memoryState = createEmptyGuardState();
    this.memoryState = this.readState();
    if (this.memoryState.inProgressSwitch) {
      const age = Date.now() - this.memoryState.inProgressSwitch.startedAt;
      if (age > SWITCH_LOCK_TTL_MS || this.memoryState.inProgressSwitch.pid === process.pid) {
        this.memoryState.inProgressSwitch = null;
        this.writeState(this.memoryState);
      }
    }
  }

  getActivatedAt(): number {
    return this.activatedAt;
  }

  getLastRotationTime(): number {
    const state = this.readState();
    if (state.recentRotations.length === 0) {
      return 0;
    }
    return state.recentRotations[state.recentRotations.length - 1].at || 0;
  }

  private normalizeModel(model?: string | null): string {
    if (!model) {
      return '*';
    }
    const norm = normalizeModelKey(model).trim().toLowerCase();
    return norm || model.trim().toLowerCase() || '*';
  }

  private readState(): GuardDiskState {
    this.memoryState = readGuardStateFromDisk(
      this.storageDir,
      this.memoryState,
      this.memoryHandledSignatures
    );
    return this.memoryState;
  }

  private writeState(state: GuardDiskState): void {
    this.memoryState = state;
    writeGuardStateToDisk(this.storageDir, state);
  }

  evaluateAutoRotateGuard(activeEmail: string): GuardDecision {
    const now = Date.now();
    const state = this.readState();
    const lowerActive = (activeEmail || '').trim().toLowerCase();

    if (now - this.activatedAt < STARTUP_GRACE_MS) {
      return {
        allowed: false,
        reason: 'startup-grace',
        detail: `Startup grace active (${Math.ceil((STARTUP_GRACE_MS - (now - this.activatedAt)) / 1000)}s left)`
      };
    }

    if (state.pausedUntil && state.pausedUntil > now) {
      const shouldNotify = !state.pauseNotifiedAt || now - state.pauseNotifiedAt > BREAKER_PAUSE_MS;
      return {
        allowed: false,
        reason: 'circuit-breaker',
        detail: state.pauseReason || 'Auto-rotation temporarily paused to prevent restart loop',
        shouldNotify
      };
    }

    if (state.inProgressSwitch && state.inProgressSwitch.pid !== process.pid) {
      return {
        allowed: false,
        reason: 'switch-in-progress',
        detail: `Another Antigravity window (PID ${state.inProgressSwitch.pid}) is switching accounts`
      };
    }

    const lastRotation = state.recentRotations[state.recentRotations.length - 1];
    if (lastRotation && now - lastRotation.at < POST_ROTATION_GRACE_MS) {
      return {
        allowed: false,
        reason: 'post-rotation-grace',
        detail: `Recent rotation ${Math.round((now - lastRotation.at) / 1000)}s ago; waiting for cooldown`
      };
    }

    // Detect stuck/no-op switch: Antigravity restarted, yet active account did not change
    if (
      lastRotation &&
      lowerActive &&
      now - lastRotation.at <= STUCK_SWITCH_WINDOW_MS &&
      lastRotation.fromEmail === lowerActive &&
      lastRotation.toEmail !== lowerActive
    ) {
      const reason = `Previous auto-switch (${lastRotation.fromEmail} -> ${lastRotation.toEmail}) did not take effect`;
      this.tripCircuitBreaker(reason);
      return { allowed: false, reason: 'circuit-breaker', detail: reason, shouldNotify: true };
    }

    const inShortWindow = state.recentRotations.filter(r => now - r.at <= SHORT_WINDOW_MS);
    if (inShortWindow.length >= SHORT_WINDOW_MAX_ROTATIONS) {
      const reason = `${inShortWindow.length} auto-rotations within ${Math.round(SHORT_WINDOW_MS / 60_000)}m`;
      this.tripCircuitBreaker(reason);
      return { allowed: false, reason: 'circuit-breaker', detail: reason, shouldNotify: true };
    }

    const inLongWindow = state.recentRotations.filter(r => now - r.at <= LONG_WINDOW_MS);
    if (inLongWindow.length >= LONG_WINDOW_MAX_ROTATIONS) {
      const reason = `${inLongWindow.length} auto-rotations within ${Math.round(LONG_WINDOW_MS / 60_000)}m`;
      this.tripCircuitBreaker(reason);
      return { allowed: false, reason: 'circuit-breaker', detail: reason, shouldNotify: true };
    }

    return { allowed: true };
  }

  acquireSwitchLock(fromEmail: string): boolean {
    const state = this.readState();
    const now = Date.now();
    if (
      state.inProgressSwitch &&
      state.inProgressSwitch.pid !== process.pid &&
      now - state.inProgressSwitch.startedAt <= SWITCH_LOCK_TTL_MS
    ) {
      return false;
    }
    state.inProgressSwitch = {
      pid: process.pid,
      startedAt: now,
      fromEmail: fromEmail.trim().toLowerCase()
    };
    this.writeState(state);
    return true;
  }

  releaseSwitchLock(): void {
    const state = this.readState();
    if (state.inProgressSwitch && state.inProgressSwitch.pid === process.pid) {
      state.inProgressSwitch = null;
      this.writeState(state);
    }
  }

  recordRotationCommit(
    fromEmail: string,
    toEmail: string,
    targetModel?: string | null,
    trigger: string = 'default',
    cooldownMs: number = DEFAULT_COOLDOWN_MS
  ): void {
    const state = this.readState();
    const now = Date.now();
    const lowerFrom = fromEmail.trim().toLowerCase();
    const lowerTo = toEmail.trim().toLowerCase();
    const modelKey = this.normalizeModel(targetModel);

    state.recentRotations.push({ at: now, fromEmail: lowerFrom, toEmail: lowerTo, modelKey, trigger });
    state.recentRotations = state.recentRotations.slice(-12);

    state.cooldowns = state.cooldowns.filter(c => c.email !== lowerFrom);
    state.cooldowns.push({ email: lowerFrom, modelKey: '*', until: now + cooldownMs });
    if (modelKey !== '*') {
      state.cooldowns.push({ email: lowerFrom, modelKey, until: now + cooldownMs });
    }
    this.writeState(state);
  }

  recordCooldown(email: string, targetModel?: string | null, cooldownMs: number = DEFAULT_COOLDOWN_MS): void {
    if (!email) {
      return;
    }
    const state = this.readState();
    const lowerEmail = email.trim().toLowerCase();
    const modelKey = this.normalizeModel(targetModel);
    state.cooldowns = state.cooldowns.filter(
      c => !(c.email === lowerEmail && (c.modelKey === modelKey || c.modelKey === '*'))
    );
    state.cooldowns.push({ email: lowerEmail, modelKey, until: Date.now() + cooldownMs });
    this.writeState(state);
  }

  isOnCooldown(email: string, targetModel?: string | null): boolean {
    if (!email) {
      return false;
    }
    const lowerEmail = email.trim().toLowerCase();
    const modelKey = this.normalizeModel(targetModel);
    const state = this.readState();
    if (state.cooldowns.some(c => c.email === lowerEmail && (c.modelKey === '*' || c.modelKey === modelKey))) {
      return true;
    }
    const now = Date.now();
    return state.recentRotations.some(r => r.fromEmail === lowerEmail && now - r.at < DEFAULT_COOLDOWN_MS);
  }

  isErrorSignatureHandled(signature?: string): boolean {
    if (!signature) {
      return false;
    }
    if (this.memoryHandledSignatures.has(signature)) {
      return true;
    }
    return this.readState().handledSignatures.includes(signature);
  }

  markErrorSignatureHandled(signature?: string): void {
    if (!signature) {
      return;
    }
    this.memoryHandledSignatures.add(signature);
    const state = this.readState();
    state.handledSignatures = state.handledSignatures.filter(s => s !== signature);
    state.handledSignatures.push(signature);
    state.handledSignatures = state.handledSignatures.slice(-MAX_HANDLED_SIGNATURES);
    this.writeState(state);
  }

  tripCircuitBreaker(reason: string): void {
    const state = this.readState();
    state.pausedUntil = Date.now() + BREAKER_PAUSE_MS;
    state.pauseReason = reason;
    this.writeState(state);
    Logger.getInstance().warn(`[AutoRotateGuard] Circuit breaker tripped (${reason}). Auto-rotation paused for 15m.`);
  }

  markPauseNotified(): void {
    const state = this.readState();
    state.pauseNotifiedAt = Date.now();
    this.writeState(state);
  }

  resetCircuitBreaker(): void {
    const state = this.readState();
    state.pausedUntil = undefined;
    state.pauseReason = undefined;
    state.pauseNotifiedAt = undefined;
    state.recentRotations = [];
    state.inProgressSwitch = null;
    this.writeState(state);
    Logger.getInstance().info('[AutoRotateGuard] Circuit breaker reset.');
  }
}
