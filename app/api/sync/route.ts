import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { getCollection } from '@/lib/mongo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function clean(c: any) {
  if (!c || typeof c.id !== 'string' || !/^[\w-]{8,64}$/.test(c.id) || typeof c.text !== 'string' || c.text.length > 20000) return null;
  const createdAt = Number(c.createdAt), updatedAt = Number(c.updatedAt);
  if (!Number.isFinite(createdAt) || !Number.isFinite(updatedAt)) return null;
  return { id: c.id as string, text: c.deleted ? '' : (c.text as string), createdAt, updatedAt, edited: !!c.edited, deleted: !!c.deleted };
}

// Push local changes and pull everything changed since the cursor. Idempotent: safe to retry.
// Conflict rule: last write wins by updatedAt (ties go to the incoming change).
export async function POST(req: NextRequest) {
  const secret = process.env.ECHO_SYNC_KEY;
  if (!secret || !process.env.MONGODB_URI) {
    return NextResponse.json({ error: 'Server not configured (set MONGODB_URI and ECHO_SYNC_KEY)' }, { status: 500 });
  }
  if (!same(req.headers.get('x-echo-key') ?? '', secret)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }); }
  const since = Number(body?.since) || 0;
  const list = (Array.isArray(body?.changes) ? body.changes.slice(0, 200) : []).map(clean).filter(Boolean) as NonNullable<ReturnType<typeof clean>>[];

  try {
    const col = await getCollection();
    const t0 = Date.now();
    const have = new Map<string, number>();
    if (list.length) {
      for (const d of await col.find({ _id: { $in: list.map((c) => c.id) } }, { projection: { updatedAt: 1 } }).toArray()) have.set(d._id, d.updatedAt);
    }
    const win = list.filter((c) => !(have.has(c.id) && have.get(c.id)! > c.updatedAt));
    const lose = list.filter((c) => !win.includes(c)).map((c) => c.id);
    if (win.length) {
      await col.bulkWrite(
        win.map((c) => ({
          replaceOne: {
            filter: { _id: c.id },
            replacement: { text: c.text, createdAt: c.createdAt, updatedAt: c.updatedAt, edited: c.edited, deleted: c.deleted, syncedAt: t0 },
            upsert: true,
          },
        })),
        { ordered: false }
      );
    }
    const LIM = 1000;
    const filter = lose.length ? { $or: [{ syncedAt: { $gte: since } }, { _id: { $in: lose } }] } : { syncedAt: { $gte: since } };
    const found = await col.find(filter).sort({ syncedAt: 1 }).limit(LIM).toArray();
    const more = found.length === LIM;
    return NextResponse.json({
      docs: found.map((d) => ({ id: d._id, text: d.text, createdAt: d.createdAt, updatedAt: d.updatedAt, edited: !!d.edited, deleted: d.deleted ? 1 : 0 })),
      more,
      cursor: more ? found[found.length - 1].syncedAt : Math.max(since, t0 - 5000),
    });
  } catch (e) {
    console.error('sync failed', e);
    return NextResponse.json({ error: 'Database unavailable' }, { status: 503 });
  }
}
