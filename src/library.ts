import type { ExtensionContext } from 'vscode';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { makeProfile, Profile } from './client';

export type Entry = Profile & { id: string };
export type Library = { entries: Entry[]; active?: string };
export type Change = { type: 'save'; profile: Profile; id?: string; forget: boolean }
  | { type: 'select' | 'remove'; id: string };

const storageId = 'orbit.profile.v1';

export async function readLibrary(context: ExtensionContext): Promise<Library> {
  const saved = await context.secrets.get(storageId);
  if (!saved) return { entries: [] };
  const data = JSON.parse(saved);
  if (Array.isArray(data.entries)) return data;
  // All windows must identify the same pre-0.2 single profile before migration.
  const id = 'legacy';
  return { entries: [{ ...makeProfile(undefined, data, false), id }], active: id };
}

export function sameEntry(a?: Entry, b?: Entry) {
  return a?.id === b?.id && a?.model === b?.model && a?.base === b?.base && a?.key === b?.key
    && (a?.protocol ?? 'chat') === (b?.protocol ?? 'chat') && a?.maxOutputTokens === b?.maxOutputTokens;
}

// SecretStorage has no compare-and-swap. Serialize read/modify/write across
// extension hosts with an exclusive local IPC name; no credentials cross IPC.
async function acquireLock(scope: string) {
  const id = createHash('sha256').update(scope).digest('hex').slice(0, 24);
  const name = `lullaby-${id}`;
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\${name}`
    : process.platform === 'linux' ? `\0${name}` : join(tmpdir(), name);
  const deadline = Date.now() + 5000;
  while (true) {
    const lock = createServer(socket => socket.destroy());
    try {
      await new Promise<void>((resolve, reject) => {
        lock.once('error', reject);
        lock.listen({ path: address, exclusive: true }, () => { lock.off('error', reject); resolve(); });
      });
      return lock;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
      if (Date.now() >= deadline) throw new Error('另一窗口正在保存模型，请稍后重试。');
      await delay(35);
    }
  }
}

export async function updateLibrary(context: ExtensionContext, change: Change, expected?: Entry) {
  const lock = await acquireLock(context.globalStorageUri.fsPath);
  try {
    const latest = await readLibrary(context);
    const entry = latest.entries.find(p => p.id === change.id);
    if (change.id && (!entry || !sameEntry(entry, expected))) return { library: latest, conflict: true };
    if (change.type === 'save') {
      const next = { ...makeProfile(entry, change.profile, change.forget), id: entry?.id ?? randomUUID() };
      if (entry) latest.entries[latest.entries.indexOf(entry)] = next;
      else latest.entries.push(next);
      latest.active = next.id;
    } else if (change.type === 'remove') {
      latest.entries = latest.entries.filter(p => p.id !== change.id);
      if (latest.active === change.id) latest.active = latest.entries[0]?.id;
    } else {
      latest.active = change.id;
    }
    await context.secrets.store(storageId, JSON.stringify(latest));
    return { library: latest, conflict: false };
  } finally {
    lock.close();
  }
}
