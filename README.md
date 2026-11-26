# Hie Echo

A private, offline-first PWA for messaging yourself. One conversation ("My Space"), stored in IndexedDB and synced to MongoDB Atlas when online.

**Stack:** Next.js 14 (App Router) · TypeScript · MongoDB Node.js driver · Vercel. No AI, no accounts, no third-party APIs.

## Setup

1. **MongoDB Atlas:** create a free cluster, add a database user, and under *Network Access* allow `0.0.0.0/0` (Vercel uses dynamic IPs). Copy the connection string.
2. **Local run:**
   ```bash
   npm install
   cp .env.example .env.local   # fill in the three values
   npm run dev                  # http://localhost:3000
   ```
   The service worker only registers in production builds (`npm run build && npm start`).
3. **Deploy:** push to GitHub, import the repo in Vercel, add the env vars below, deploy. `vercel.json` is already configured.
4. **First launch on each device:** open the app, go to **Settings > Sync key**, enter your `ECHO_SYNC_KEY`, tap **Save key**. Messages typed before this stay saved locally and sync once the key is set.
5. **Install:** Android Chrome: menu > *Install app* (or Settings > Install app). Desktop Chrome/Edge: install icon in the address bar.

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Atlas connection string (server only) |
| `MONGODB_DB` | Database name, default `hie_echo` |
| `ECHO_SYNC_KEY` | Shared secret; the sync API rejects requests without it |

## How it works

- **Offline:** every send, edit and delete writes to IndexedDB first. The service worker caches the app shell, so it opens with no connection.
- **Sync queue:** each message has a `dirty` flag. Sync pushes dirty messages and pulls server changes (launch, reconnect, tab focus, every 60 s, after each change). Failures retry with exponential backoff (up to 60 s). Local messages are never removed on failure.
- **No duplicates:** message IDs are UUIDs generated on the device and used as the MongoDB `_id`, so retries are idempotent.
- **Conflicts:** last write wins by `updatedAt`. A local edit made during an in-flight sync is kept and re-sent.
- **Deletes:** messages become tombstones (text blanked) so deletions sync to other devices.
- **Status:** *Saved locally* (waiting to sync), *Syncing*, *Synced*, *Sync failed* (tap it for details).
- **PIN:** stored only as a salted PBKDF2-SHA256 verifier (210k iterations). 5 wrong attempts pause unlock for 30 s. Inactivity lock is configurable in Settings.
- **Search/export:** fully local. Export TXT or JSON for the whole conversation or for the current search results; tap a result to jump to the message.

## Limits worth knowing

- The PIN is an app lock, not encryption: IndexedDB and MongoDB contents are not encrypted at rest by the app. Use a device screen lock, and keep your Atlas cluster private.
- To ship an update that changes cached assets, bump `V` in `public/sw.js`.
- Icons were generated as PNGs in `public/icons/`; replace them to rebrand.
