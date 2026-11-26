// IndexedDB layer. Every message carries `dirty` (1 = change not yet on the server): that flag is the sync queue.
export type Msg = { id: string; text: string; createdAt: number; updatedAt: number; edited: boolean; deleted: number; dirty: number };

const MSG = 'messages', META = 'meta';
let dbp: Promise<IDBDatabase> | null = null;

const open = () =>
  (dbp ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('hie-echo', 1);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore(MSG, { keyPath: 'id' });
      s.createIndex('dirty', 'dirty');
      r.result.createObjectStore(META, { keyPath: 'key' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { dbp = null; no(r.error); };
  }));

const rq = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

async function run<T>(names: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => Promise<T>): Promise<T> {
  const t = (await open()).transaction(names, mode);
  const done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
  done.catch(() => {});
  try { const out = await fn(t); await done; return out; } catch (e) { try { t.abort(); } catch {} throw e; }
}

export const allMessages = () => run([MSG], 'readonly', (t) => rq<Msg[]>(t.objectStore(MSG).getAll()));
export const putMessage = (m: Msg) => run([MSG], 'readwrite', async (t) => { await rq(t.objectStore(MSG).put(m)); });
export const dirtyMessages = (n = 100) => run([MSG], 'readonly', (t) => rq<Msg[]>(t.objectStore(MSG).index('dirty').getAll(1, n)));
export const getMeta = <T>(k: string) => run([META], 'readonly', async (t) => (await rq<{ value: T } | undefined>(t.objectStore(META).get(k)))?.value);
export const setMeta = (k: string, value: unknown) => run([META], 'readwrite', async (t) => { await rq(t.objectStore(META).put({ key: k, value })); });

// Clearing = tombstoning every message so the deletion syncs to other devices.
export const clearAll = () =>
  run([MSG], 'readwrite', async (t) => {
    const s = t.objectStore(MSG), now = Date.now();
    for (const m of await rq<Msg[]>(s.getAll())) if (!m.deleted) await rq(s.put({ ...m, text: '', deleted: 1, dirty: 1, updatedAt: now }));
  });

// Apply a server response atomically. Local edits made while the request was in flight stay dirty and win if newer.
export const applySync = (pushed: Msg[], docs: Msg[], cursor: number) =>
  run([MSG, META], 'readwrite', async (t) => {
    const s = t.objectStore(MSG);
    for (const p of pushed) {
      const cur = await rq<Msg | undefined>(s.get(p.id));
      if (cur && cur.updatedAt === p.updatedAt) await rq(s.put({ ...cur, dirty: 0 }));
    }
    for (const d of docs) {
      const cur = await rq<Msg | undefined>(s.get(d.id));
      if (cur && cur.dirty && cur.updatedAt > d.updatedAt) continue;
      await rq(s.put({ ...d, dirty: 0 }));
    }
    await rq(t.objectStore(META).put({ key: 'cursor', value: cursor }));
  });
