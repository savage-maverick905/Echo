'use client';
import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Msg, allMessages, clearAll, getMeta, putMessage, setMeta } from '@/lib/db';
import { PinRec, checkPin, makePin } from '@/lib/pin';
import { syncOnce } from '@/lib/sync';

const uid = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const p2 = (n: number) => String(n).padStart(2, '0');
const stamp = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const day = (t: number) => {
  const d = new Date(t), n = new Date(), y = new Date(n);
  y.setDate(n.getDate() - 1);
  if (d.toDateString() === n.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
};

const P: Record<string, ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  sliders: <><path d="M3 7h9M16 7h5M3 17h5M12 17h9" /><circle cx="14" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  send: <path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m5 12 4 4 10-10" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></>,
};
const Ic = ({ n, s = 20 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>
);

function Hl({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

function exportMsgs(list: Msg[], fmt: 'txt' | 'json', what: 'conversation' | 'search', q: string, name: string) {
  const now = Date.now();
  const body = fmt === 'json'
    ? JSON.stringify({
        app: 'Hie Echo', conversation: name, exportedAt: new Date(now).toISOString(), ...(what === 'search' ? { query: q } : {}), count: list.length,
        messages: list.map((m) => ({ id: m.id, text: m.text, createdAt: new Date(m.createdAt).toISOString(), updatedAt: new Date(m.updatedAt).toISOString(), edited: m.edited })),
      }, null, 2)
    : `Hie Echo - ${name}${what === 'search' ? ` (search: "${q}")` : ''}\nExported ${stamp(now)}, ${list.length} messages\n\n` +
      list.map((m) => `[${stamp(m.createdAt)}]${m.edited ? ` (edited ${stamp(m.updatedAt)})` : ''} ${m.text.replace(/\n/g, '\n    ')}`).join('\n') + '\n';
  const url = URL.createObjectURL(new Blob([body], { type: fmt === 'json' ? 'application/json' : 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `hie-echo-${what}-${stamp(now).replace(/[: ]/g, '-')}.${fmt}`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="ov" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sh"><h2>{title}</h2><button className="ib" aria-label="Close" onClick={onClose}><Ic n="x" /></button></div>
        {children}
      </div>
    </div>
  );
}

function Lock({ rec, onOk }: { rec: PinRec; onOk: () => void }) {
  const [v, setV] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const fails = useRef(0), until = useRef(0);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!v || busy) return;
    if (Date.now() < until.current) return setMsg('Too many attempts. Wait a moment.');
    setBusy(true);
    const ok = await checkPin(v, rec).catch(() => false);
    setBusy(false);
    if (ok) return onOk();
    setV('');
    if (++fails.current >= 5) { fails.current = 0; until.current = Date.now() + 30000; setMsg('Too many attempts. Try again in 30 seconds.'); } else setMsg('Incorrect PIN');
  };
  return (
    <main className="lock">
      <form onSubmit={go}>
        <img src="/icons/icon-192.png" width={72} height={72} alt="" />
        <h1>Hie Echo</h1>
        <p>Enter your PIN to continue</p>
        <input type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={8} value={v} onChange={(e) => { setV(e.target.value.replace(/\D/g, '')); setMsg(''); }} aria-label="PIN" />
        <div className="err">{msg}</div>
        <button className="btn pri" disabled={busy || !v}>Unlock</button>
      </form>
    </main>
  );
}

function PinDialog({ mode, rec, onClose, onSave }: { mode: 'set' | 'change' | 'disable'; rec: PinRec | null; onClose: () => void; onSave: (r: PinRec | null) => void }) {
  const [cur, setCur] = useState(''), [a, setA] = useState(''), [b, setB] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode !== 'set' && !(rec && (await checkPin(cur, rec)))) return setErr('Current PIN is incorrect');
      if (mode === 'disable') return onSave(null);
      if (!/^\d{4,8}$/.test(a)) return setErr('PIN must be 4 to 8 digits');
      if (a !== b) return setErr('PINs do not match');
      onSave(await makePin(a));
    } finally { setBusy(false); }
  };
  const f = (label: string, v: string, set: (s: string) => void, focus = false) => (
    <label className="fld">{label}<input type="password" inputMode="numeric" autoComplete="off" autoFocus={focus} maxLength={8} value={v} onChange={(e) => { set(e.target.value.replace(/\D/g, '')); setErr(''); }} /></label>
  );
  return (
    <Modal title={mode === 'set' ? 'Set PIN' : mode === 'change' ? 'Change PIN' : 'Disable PIN'} onClose={onClose}>
      <form onSubmit={submit}>
        {mode !== 'set' && f('Current PIN', cur, setCur, true)}
        {mode !== 'disable' && <>{f(mode === 'change' ? 'New PIN' : 'PIN (4 to 8 digits)', a, setA, mode === 'set')}{f('Confirm PIN', b, setB)}</>}
        <div className="err">{err}</div>
        <div className="btns"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className={'btn ' + (mode === 'disable' ? 'danger' : 'pri')} disabled={busy}>{mode === 'disable' ? 'Disable PIN' : 'Save PIN'}</button></div>
      </form>
    </Modal>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [pin, setPin] = useState<PinRec | null>(null);
  const [locked, setLocked] = useState(false);
  const [idle, setIdle] = useState(5);
  const [key, setKey] = useState('');
  const [last, setLast] = useState(0);
  const [sync, setSync] = useState<'idle' | 'syncing' | 'failed'>('idle');
  const [err, setErr] = useState('');
  const [online, setOnline] = useState(true);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<Msg | null>(null);
  const [sheet, setSheet] = useState<Msg | null>(null);
  const [delAsk, setDelAsk] = useState(false);
  const [settings, setSettings] = useState(false);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [pinMode, setPinMode] = useState<null | 'set' | 'change' | 'disable'>(null);
  const [clearAsk, setClearAsk] = useState(false);
  const [toast, setToast] = useState('');
  const [flash, setFlash] = useState('');
  const [install, setInstall] = useState<any>(null);
  const [name, setName] = useState('My Space');
  const [dp, setDp] = useState<string | null>(null);
  const displayName = name.trim() || 'My Space';

  const taRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastId = useRef('');
  const toastT = useRef<any>();
  const syncT = useRef<any>();
  const busy = useRef(false), again = useRef(false), fails = useRef(0);
  const active = useRef(Date.now());

  const note = (s: string) => { setToast(s); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(''), 2200); };

  const refresh = useCallback(async () => {
    const all = await allMessages();
    all.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    setMsgs(all);
  }, []);

  // Sync: runs on launch, on reconnect, on focus, every minute, and after every change. Failures retry with backoff.
  const runSync = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    if (!navigator.onLine) return;
    busy.current = true;
    setSync('syncing');
    const e = await syncOnce();
    busy.current = false;
    await refresh().catch(() => {});
    clearTimeout(syncT.current);
    if (e) {
      fails.current++;
      setSync('failed'); setErr(e);
      syncT.current = setTimeout(runSync, Math.min(60000, 2000 * 2 ** fails.current));
    } else {
      fails.current = 0;
      setSync('idle'); setErr('');
      const t = Date.now();
      setLast(t); setMeta('lastSync', t).catch(() => {});
      if (again.current) { again.current = false; runSync(); }
    }
  }, [refresh]);

  useEffect(() => {
    (async () => {
      const [p, i, k, l, pr] = await Promise.all([getMeta<PinRec>('pin'), getMeta<number>('idle'), getMeta<string>('syncKey'), getMeta<number>('lastSync'), getMeta<{ name: string; dp: string | null }>('profile')]);
      if (p) { setPin(p); setLocked(true); }
      if (i !== undefined) setIdle(i);
      setKey(k ?? ''); setLast(l ?? 0);
      if (pr) { setName(pr.name); setDp(pr.dp); }
      await refresh();
    })().catch(() => note('Local storage is unavailable in this browser')).finally(() => setReady(true));
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => { setOnline(true); runSync(); }, off = () => setOnline(false), vis = () => { if (!document.hidden) runSync(); };
    const bip = (e: Event) => { e.preventDefault(); setInstall(e); };
    window.addEventListener('online', on); window.addEventListener('offline', off);
    document.addEventListener('visibilitychange', vis); window.addEventListener('beforeinstallprompt', bip);
    const iv = setInterval(runSync, 60000);
    runSync();
    return () => {
      window.removeEventListener('online', on); window.removeEventListener('offline', off);
      document.removeEventListener('visibilitychange', vis); window.removeEventListener('beforeinstallprompt', bip);
      clearInterval(iv); clearTimeout(syncT.current);
    };
  }, [runSync]);

  // Keep the app exactly as tall as the visible area, so the keyboard never pushes the header off screen.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      document.documentElement.style.setProperty('--app-h', vv.height + 'px');
      if (window.scrollY || vv.offsetTop) window.scrollTo(0, 0);
    };
    fit();
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);

  const lockNow = () => {
    setSettings(false); setSheet(null); setSearching(false); setQ(''); setPinMode(null); setClearAsk(false); setLocked(true);
  };

  // Inactivity lock
  useEffect(() => {
    if (!pin || locked || !idle) return;
    const bump = () => { active.current = Date.now(); };
    const check = () => { if (Date.now() - active.current > idle * 60000) lockNow(); };
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', check);
    const iv = setInterval(check, 5000);
    return () => { evs.forEach((e) => window.removeEventListener(e, bump, { capture: true })); document.removeEventListener('visibilitychange', check); clearInterval(iv); };
  }, [pin, locked, idle]);

  const visible = useMemo(() => msgs.filter((m) => !m.deleted), [msgs]);
  const pending = useMemo(() => msgs.filter((m) => m.dirty).length, [msgs]);
  const terms = useMemo(() => q.toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const results = useMemo(() => (terms.length ? visible.filter((m) => terms.every((t) => m.text.toLowerCase().includes(t))).reverse() : []), [terms, visible]);

  useEffect(() => {
    if (locked || !ready) { lastId.current = ''; return; }
    const id = visible[visible.length - 1]?.id ?? '';
    if (id !== lastId.current) { lastId.current = id; endRef.current?.scrollIntoView(); }
  }, [visible, locked, ready]);

  useEffect(() => {
    const t = taRef.current;
    if (t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; }
  }, [draft, locked]);

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    const now = Date.now();
    try {
      if (editing) {
        const cur = msgs.find((m) => m.id === editing.id) ?? editing;
        if (text !== cur.text) await putMessage({ ...cur, text, updatedAt: now, edited: true, dirty: 1 });
        setEditing(null);
      } else {
        await putMessage({ id: uid(), text, createdAt: now, updatedAt: now, edited: false, deleted: 0, dirty: 1 });
      }
    } catch { return note('Could not save. Storage may be full.'); }
    setDraft('');
    await refresh();
    runSync();
  };

  const startEdit = (m: Msg) => { setEditing(m); setDraft(m.text); setSheet(null); setTimeout(() => taRef.current?.focus(), 50); };
  const cancelEdit = () => { setEditing(null); setDraft(''); };
  const del = async (m: Msg) => {
    await putMessage({ ...m, text: '', deleted: 1, dirty: 1, updatedAt: Date.now() });
    if (editing?.id === m.id) cancelEdit();
    setSheet(null); await refresh(); runSync(); note('Message deleted');
  };
  const copy = async (m: Msg) => { try { await navigator.clipboard.writeText(m.text); note('Copied'); } catch { note('Copy not available'); } setSheet(null); };
  const doClear = async () => { await clearAll(); cancelEdit(); setClearAsk(false); await refresh(); runSync(); note('Conversation cleared'); };
  const jump = (id: string) => {
    setSearching(false); setFlash(id);
    setTimeout(() => document.getElementById('m-' + id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
    setTimeout(() => setFlash(''), 2200);
  };
  const savePin = async (r: PinRec | null) => { await setMeta('pin', r); setPin(r); setPinMode(null); note(r ? 'PIN saved' : 'PIN disabled'); };
  const saveProfile = (n: string, d: string | null) => { setName(n); setDp(d); setMeta('profile', { name: n, dp: d }).catch(() => note('Could not save profile')); };
  const pickDp = (f?: File) => {
    if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      const c = document.createElement('canvas'), m = Math.min(img.width, img.height);
      c.width = c.height = 256;
      c.getContext('2d')!.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      saveProfile(name, c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); note('Could not read that image'); };
    img.src = url;
  };
  const saveKey = async () => { await setMeta('syncKey', key.trim()); fails.current = 0; note('Sync key saved'); runSync(); };
  const syncNow = () => { if (!navigator.onLine) return note('You are offline. Changes are saved locally.'); fails.current = 0; runSync(); };
  const doExport = (list: Msg[], fmt: 'txt' | 'json', what: 'conversation' | 'search') => {
    if (!list.length) return note('Nothing to export');
    exportMsgs(list, fmt, what, q, displayName); note('Exported');
  };

  if (!ready) return <main className="lock"><img src="/icons/icon-192.png" width={72} height={72} alt="Hie Echo" /></main>;
  if (locked && pin) return <Lock rec={pin} onOk={() => { active.current = Date.now(); setLocked(false); }} />;

  const status = sync === 'syncing' ? 'Syncing' : sync === 'failed' ? 'Sync failed' : pending ? 'Saved locally' : 'Synced';
  const cls = sync === 'syncing' ? 'syncing' : sync === 'failed' ? 'failed' : pending ? 'local' : 'synced';

  return (
    <div className="app">
      <header className="top">
        <div className="bar">
          <div className="brand"><span className="dot" />Hie Echo</div>
          <button className={'ib' + (searching ? ' on' : '')} aria-label="Search" onClick={() => setSearching((s) => !s)}><Ic n="search" /></button>
          {pin && <button className="ib" aria-label="Lock now" onClick={lockNow}><Ic n="lock" /></button>}
          <button className="ib" aria-label="Settings" onClick={() => setSettings(true)}><Ic n="sliders" /></button>
        </div>
        <div className="conv">
          <div className="who">
            <button className="av" aria-label="Profile settings" onClick={() => setSettings(true)}><img src={dp || '/icons/icon-192.png'} alt="" /></button>
            <div><h1>{displayName}</h1><small>{visible.length} {visible.length === 1 ? 'message' : 'messages'}{online ? '' : ' (offline)'}</small></div>
          </div>
          <button className={'pill ' + cls} onClick={() => setSettings(true)} aria-label={'Sync status: ' + status}><i />{status}</button>
        </div>
        {searching && (
          <div className="search">
            <Ic n="search" s={18} />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${displayName}`} enterKeyHint="search" aria-label="Search messages" />
            {q && <button className="ib sm" aria-label="Clear search" onClick={() => setQ('')}><Ic n="x" s={16} /></button>}
          </div>
        )}
      </header>

      <div className="main">
        <div className="msgs">
          {!visible.length && <div className="empty"><h2>Your space is empty</h2><p>Write a note, idea or reminder below. It stays on this device, works offline and syncs when you are online.</p></div>}
          {visible.map((m, i) => (
            <div key={m.id}>
              {(i === 0 || day(m.createdAt) !== day(visible[i - 1].createdAt)) && <div className="day"><span>{day(m.createdAt)}</span></div>}
              <div className="row">
                <div id={'m-' + m.id} className={'bub' + (flash === m.id ? ' flash' : '')} role="button" tabIndex={0}
                  onClick={() => { setSheet(m); setDelAsk(false); }} onKeyDown={(e) => e.key === 'Enter' && (setSheet(m), setDelAsk(false))}>
                  <span className="txt">{m.text}</span>
                  <span className="meta">{m.edited && 'edited '}{hm(m.createdAt)}<Ic n={m.dirty ? (sync === 'failed' ? 'alert' : 'clock') : 'check'} s={12} /></span>
                </div>
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        {searching && (
          <div className="results">
            {!terms.length ? <p className="hint pad">Type to search every message. Search works offline.</p> : (
              <>
                <div className="rhead">
                  <span>{results.length} {results.length === 1 ? 'result' : 'results'}</span>
                  {results.length > 0 && <span className="btns"><button className="btn sm" onClick={() => doExport(results, 'txt', 'search')}>TXT</button><button className="btn sm" onClick={() => doExport(results, 'json', 'search')}>JSON</button></span>}
                </div>
                {results.map((m) => (
                  <button key={m.id} className="res" onClick={() => jump(m.id)}>
                    <time>{stamp(m.createdAt)}</time>
                    <span><Hl text={m.text} terms={terms} /></span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      <footer className="comp">
        {editing && <div className="editbar"><div><b>Editing message</b><span>{editing.text}</span></div><button className="ib sm" aria-label="Cancel edit" onClick={cancelEdit}><Ic n="x" s={16} /></button></div>}
        <div className="cin">
          <textarea ref={taRef} rows={1} maxLength={20000} value={draft} placeholder="Message yourself" aria-label="Message"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); send(); } }} />
          <button className="send" aria-label={editing ? 'Save edit' : 'Send'} disabled={!draft.trim()} onClick={send}><Ic n={editing ? 'check' : 'send'} s={20} /></button>
        </div>
      </footer>

      {sheet && (
        <Modal title="Message" onClose={() => setSheet(null)}>
          <p className="prev">{sheet.text}</p>
          <p className="hint">Sent {stamp(sheet.createdAt)}{sheet.edited ? `, edited ${stamp(sheet.updatedAt)}` : ''}</p>
          {delAsk ? (
            <><p className="hint">Delete this message? This cannot be undone.</p>
              <div className="btns"><button className="btn" onClick={() => setDelAsk(false)}>Cancel</button><button className="btn danger" onClick={() => del(sheet)}>Delete</button></div></>
          ) : (
            <div className="btns"><button className="btn pri" onClick={() => startEdit(sheet)}>Edit</button><button className="btn" onClick={() => copy(sheet)}>Copy</button><button className="btn danger" onClick={() => setDelAsk(true)}>Delete</button></div>
          )}
        </Modal>
      )}

      {settings && (
        <Modal title="Settings" onClose={() => setSettings(false)}>
          <section className="first">
            <h3>Profile</h3>
            <div className="prof">
              <span className="av lg"><img src={dp || '/icons/icon-192.png'} alt="" /></span>
              <div className="btns">
                <label className="btn">Choose photo<input type="file" accept="image/*" hidden onChange={(e) => { pickDp(e.target.files?.[0]); e.target.value = ''; }} /></label>
                {dp && <button className="btn" onClick={() => saveProfile(name, null)}>Use default</button>}
              </div>
            </div>
            <label className="fld">Conversation name<input value={name} maxLength={30} placeholder="My Space" onChange={(e) => saveProfile(e.target.value, dp)} /></label>
            <p className="hint">Name and photo are kept on this device.</p>
          </section>
          <section>
            <h3>Security</h3>
            <p className="hint">{pin ? 'PIN protection is on.' : 'Add an optional PIN to lock Hie Echo.'}</p>
            <div className="btns">
              {!pin ? <button className="btn pri" onClick={() => setPinMode('set')}>Set PIN</button> : (
                <><button className="btn" onClick={() => setPinMode('change')}>Change PIN</button><button className="btn" onClick={lockNow}>Lock now</button><button className="btn" onClick={() => setPinMode('disable')}>Disable PIN</button></>
              )}
            </div>
            <label className="fld">Lock after inactivity
              <select disabled={!pin} value={idle} onChange={(e) => { const v = +e.target.value; setIdle(v); setMeta('idle', v); }}>
                {([[0, 'Never'], [1, '1 minute'], [2, '2 minutes'], [5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes']] as [number, string][]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          </section>
          <section>
            <h3>Sync</h3>
            <div className="kv"><span>Status</span><b className={'c-' + cls}>{status}</b></div>
            <div className="kv"><span>Connection</span><b>{online ? 'Online' : 'Offline'}</b></div>
            <div className="kv"><span>Waiting to sync</span><b>{pending}</b></div>
            <div className="kv"><span>Last synced</span><b>{last ? stamp(last) : 'Never'}</b></div>
            {sync === 'failed' && <p className="hint err">{err}. Your messages are safe on this device and sync retries automatically.</p>}
            <label className="fld">Sync key<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Same value as ECHO_SYNC_KEY" /></label>
            <div className="btns"><button className="btn" onClick={saveKey}>Save key</button><button className="btn pri" onClick={syncNow}>Sync now</button></div>
          </section>
          <section>
            <h3>Export</h3>
            <p className="hint">Download the whole conversation with timestamps.</p>
            <div className="btns"><button className="btn" onClick={() => doExport(visible, 'txt', 'conversation')}>Export TXT</button><button className="btn" onClick={() => doExport(visible, 'json', 'conversation')}>Export JSON</button></div>
          </section>
          <section>
            <h3>Data</h3>
            <div className="btns">
              {install && <button className="btn" onClick={async () => { install.prompt(); await install.userChoice.catch(() => {}); setInstall(null); }}>Install app</button>}
              <button className="btn danger" onClick={() => setClearAsk(true)}>Clear conversation</button>
            </div>
          </section>
          <p className="hint ver">Hie Echo 1.0</p>
        </Modal>
      )}

      {pinMode && <PinDialog mode={pinMode} rec={pin} onClose={() => setPinMode(null)} onSave={savePin} />}

      {clearAsk && (
        <Modal title="Clear conversation?" onClose={() => setClearAsk(false)}>
          <p className="hint">All {visible.length} messages will be deleted from this device and from the server on every synced device. This cannot be undone. Export first if you want a copy.</p>
          <div className="btns"><button className="btn" onClick={() => setClearAsk(false)}>Cancel</button><button className="btn danger" onClick={doClear}>Clear everything</button></div>
        </Modal>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
