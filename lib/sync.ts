import { applySync, dirtyMessages, getMeta, Msg } from './db';

// One sync pass: push dirty messages, pull server changes. Returns null on success or an error message.
export async function syncOnce(): Promise<string | null> {
  try {
    const key = (await getMeta<string>('syncKey')) || '';
    for (let i = 0; i < 20; i++) {
      const changes = await dirtyMessages(100);
      const since = (await getMeta<number>('cursor')) ?? 0;
      const r = await fetch('/api/sync', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-echo-key': key },
        body: JSON.stringify({ changes: changes.map(({ dirty, ...m }) => m), since }),
      });
      if (r.status === 401) throw new Error('Wrong or missing sync key');
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `Server error ${r.status}`);
      const { docs, cursor, more } = (await r.json()) as { docs: Msg[]; cursor: number; more: boolean };
      await applySync(changes, docs, cursor);
      if (changes.length < 100 && !more) break;
    }
    return null;
  } catch (e: any) {
    return e?.message || 'Sync failed';
  }
}
