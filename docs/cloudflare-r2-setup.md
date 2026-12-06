# Cloudflare R2 Setup (M4 video storage)

Everything in M4 is implemented and tested locally **except live R2** — no
credentials exist in this environment, so real-account verification is an
external blocker. Follow these steps once to activate it.

## 1. Create the bucket (private, never public)

1. Cloudflare dashboard → **R2 Object Storage** → enable (free tier: 10 GB
   storage / 10 M Class A ops per month — well under the $10/mo budget).
2. **Create bucket** → name it (e.g. `saqr-media`) → location nearest the VPS →
   **do not** enable public access. Public bucket = broken access control.
3. Optional but recommended: set a **lifecycle rule** deleting objects under
   `originals/` older than 90 days if you keep only processed renditions.

## 2. API token (server-side only)

1. **Manage R2 API Tokens** → **Create API token** →
   **Object Read & Write**, scoped to that one bucket.
2. Copy the values immediately (they are shown once):
   - `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`
3. Account ID: dashboard sidebar → **R2** → URL contains `/accounts/<ACCOUNT_ID>`.

## 3. Environment variables (VPS + local `.env`)

Set exactly these names (see `.env.example` for the template):

```
R2_ACCOUNT_ID=           # from the dashboard URL
R2_ACCESS_KEY_ID=        # token from step 2
R2_SECRET_ACCESS_KEY=    # token from step 2
R2_BUCKET=saqr-media
R2_ENDPOINT=             # optional — defaults to https://<account>.r2.cloudflarestorage.com
PLAYBACK_SIGNING_SECRET= # ≥32 chars: node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
FFMPEG_PATH=             # optional, only if ffmpeg/ffprobe are not on PATH
FFPROBE_PATH=
```

Never expose these to the browser (`VITE_*` is forbidden for them) and never
commit real values.

## 4. CORS (browser → R2 direct uploads)

The Mini App uploads parts **directly** to R2 with short-lived presigned URLs,
so the bucket needs a CORS rule allowing only your admin origins:

```json
[
  {
    "AllowedOrigins": ["https://www.saqr7.tech", "http://localhost:4173"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 600
  }
]
```

Dashboard → bucket → **Settings → CORS policy** → paste. `ETag` must be
exposed: the complete-multipart call needs it. Wildcard origins are NOT
allowed — add every real admin origin instead.

## 5. Run the processes

```bash
pnpm --filter @workspace/api-server run video        # encoding worker (built)
pnpm --filter @workspace/api-server run bot          # Telegram bot worker
pnpm --filter @workspace/api-server run start        # API
```

The video worker holds a Postgres advisory lock (`0x53415156`): running a
second copy exits immediately, so encoding is always ONE job at a time —
required for the 2-vCPU/8 GB Hostinger KVM 2.

## 6. Verify (live checks — not covered by the test suite)

1. Admin Mini App → course editor → video lesson → **Choose video file** →
   watch part progress reach 100%.
2. Status flips `uploaded → processing → ready` (worker logs `video ready`).
3. Public course page shows the published course; a **draft** course 404s.
4. Open the browser network tab: parts go to `*.r2.cloudflarestorage.com`,
   **not** to the API host; playlists load from `/api/playback/<token>/…`.
5. Copy a playback URL into a private window: after the token TTL (10 min) it
   must return 403.

## Local vs live verification

| Check | Where it is proven |
|---|---|
| Upload authorization, validation, multipart lifecycle, cancel, expiry | automated tests (in-memory storage double) |
| Job queue, retries, duplicate prevention, failure states | automated tests (PGlite + real migrations) |
| FFmpeg encode → HLS → thumbnail → temp cleanup | automated test with a **real** FFmpeg on a generated video |
| Playback token auth, expiry, tampering, cross-course/lesson rejection | automated tests |
| Public catalog/detail visibility + no private metadata leakage | automated tests |
| **Real R2 account: presigns, CORS, multipart against Cloudflare** | **NOT tested here — needs steps 1–4 (owner)** |
| Cloudflare Worker edge playback auth | deferred; Express playback route is the local/dev fallback (`shortcut:` in `routes/playback.ts`) |
