/**
 * Chat WAL & SQLite Utilities
 * Scans conversation SQLite databases and WAL files for workspace associations,
 * activity timestamps, and un-flushed quota errors.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as vscode from 'vscode';

const IGNORED_URI_SUBSTRINGS = [
  '/.gemini/antigravity/brain/',
  '/.gemini/antigravity-ide/brain/',
  '/absolute/path/to/file',
  '/path/to/notes.md'
];

const WAL_QUOTA_PATTERNS = [
  'resource_exhausted',
  'individual quota',
  'baseline quota',
  'quota exceeded',
  'quota exhausted',
  'no capacity available',
  'model quota',
  'too many requests'
];

export function getDataRoots(): string[] {
  const home = os.homedir();
  return ['antigravity', 'antigravity-ide']
    .map(name => path.join(home, '.gemini', name))
    .filter(dir => {
      try {
        return fs.statSync(dir).isDirectory();
      } catch {
        return false;
      }
    });
}

export function normalizeWorkspacePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function uriToFsPath(uri: string): string | null {
  const match = /^file:\/\/\/(.*)$/i.exec(uri);
  if (!match) {
    return null;
  }
  let decoded = match[1];
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw segment if percent-decoding fails
  }
  decoded = decoded.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!decoded.includes(':')) {
    decoded = `/${decoded}`;
  }
  return decoded.toLowerCase();
}

export function getCurrentWorkspacePath(): string | null {
  try {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return null;
    }
    if (folders[0].uri.scheme !== 'file') {
      return null;
    }
    return normalizeWorkspacePath(folders[0].uri.fsPath);
  } catch {
    return null;
  }
}

export function getConversationWorkspaces(conversationId: string): string[] {
  const found = new Set<string>();
  for (const root of getDataRoots()) {
    const dbPath = path.join(root, 'conversations', `${conversationId}.db`);
    if (!fs.existsSync(dbPath)) {
      continue;
    }

    for (const file of [dbPath, `${dbPath}-wal`]) {
      try {
        const size = fs.statSync(file).size;
        if (size === 0) {
          continue;
        }
        const length = Math.min(size, 2 * 1024 * 1024);
        const buffer = Buffer.alloc(length);
        const fd = fs.openSync(file, 'r');
        fs.readSync(fd, buffer, 0, length, 0);
        fs.closeSync(fd);

        for (const match of buffer.toString('latin1').matchAll(/file:\/\/\/[A-Za-z0-9%._:/-]{3,200}/g)) {
          const parsed = uriToFsPath(match[0]);
          if (!parsed) {
            continue;
          }
          if (IGNORED_URI_SUBSTRINGS.some(sub => parsed.includes(sub))) {
            continue;
          }
          found.add(parsed);
        }
      } catch {
        // ignore unreadable sqlite/wal file
      }
    }
  }
  return [...found];
}

export function conversationBelongsToWorkspace(conversationId: string, workspace: string): boolean {
  if (!workspace) {
    return true;
  }
  const paths = getConversationWorkspaces(conversationId);
  if (paths.length === 0) {
    return false;
  }
  return paths.some(p => p === workspace || p.startsWith(`${workspace}/`));
}

export function checkConversationExists(id?: string): boolean {
  if (!id || id === '_new') {
    return false;
  }
  try {
    return getDataRoots().some(
      base =>
        fs.existsSync(path.join(base, 'brain', id)) ||
        fs.existsSync(path.join(base, 'conversations', `${id}.db`))
    );
  } catch {
    return false;
  }
}

export function getConversationLastActivityMs(conversationId?: string): number {
  if (!conversationId) {
    return 0;
  }
  let latest = 0;
  for (const root of getDataRoots()) {
    const files = [
      path.join(root, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl'),
      path.join(root, 'conversations', `${conversationId}.db`),
      path.join(root, 'conversations', `${conversationId}.db-wal`)
    ];
    for (const file of files) {
      try {
        const mtime = fs.statSync(file).mtimeMs;
        if (mtime > latest) {
          latest = mtime;
        }
      } catch {
        // file may not exist
      }
    }
  }
  return latest;
}

export function getConversationWalMtimeMs(conversationId?: string): number {
  if (!conversationId) {
    return 0;
  }
  let latest = 0;
  for (const root of getDataRoots()) {
    for (const suffix of ['.db', '.db-wal']) {
      try {
        const mtime = fs.statSync(path.join(root, 'conversations', `${conversationId}${suffix}`)).mtimeMs;
        if (mtime > latest) {
          latest = mtime;
        }
      } catch {
        // ignore missing file
      }
    }
  }
  return latest;
}

export function hasRecentWalQuotaError(conversationId: string, maxAgeMs: number): { found: boolean; signature?: string } {
  const now = Date.now();
  for (const root of getDataRoots()) {
    const walPath = path.join(root, 'conversations', `${conversationId}.db-wal`);
    try {
      const stat = fs.statSync(walPath);
      if (stat.size === 0 || now - stat.mtimeMs > maxAgeMs) {
        continue;
      }
      const readLen = Math.min(stat.size, 65536);
      const buf = Buffer.alloc(readLen);
      const fd = fs.openSync(walPath, 'r');
      fs.readSync(fd, buf, 0, readLen, Math.max(0, stat.size - readLen));
      fs.closeSync(fd);

      const tail = buf.toString('latin1').toLowerCase();
      for (const pattern of WAL_QUOTA_PATTERNS) {
        if (tail.includes(pattern)) {
          return { found: true, signature: `wal:${conversationId}:${pattern}:${Math.floor(stat.mtimeMs / 5000)}` };
        }
      }
    } catch {
      // ignore missing/locked wal
    }
  }
  return { found: false };
}
