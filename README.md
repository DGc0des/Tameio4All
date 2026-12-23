# Tameio4All

Cash-register closing for any shop: count the till, log expenses and card/delivery income,
get the envelope (Φάκελος) breakdown and a shareable end-of-day summary.

## Develop
    npm install
    npm run dev        # http://localhost:5173 — on a phone use http://<your-Mac-LAN-IP>:5173 (same Wi-Fi)
    npm test           # unit + UI tests
    npm run typecheck
    npm run build      # typecheck + production build into dist/ (with the offline service worker)
    npm run test:db    # migrations + database tests on a throwaway local Postgres, see supabase/tests/README.md
Requires Node 22.12+ (or 24+).

## Deploy (Vercel, one-time setup)
1. vercel.com → Add New → Project → import the GitHub repo `DGc0des/Tameio4All`.
2. Framework preset: Vite (auto-detected). Build command `npm run build`, output `dist`.
3. Register `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel before the first deploy
   (the build ships with them `undefined` otherwise; see the dashboard section).
4. Deploy. Every push to `main` redeploys. Phones that have the app open are offered the new version; it never reloads by itself.
5. Security headers (CSP, nosniff, no-referrer, X-Frame-Options) come from `vercel.json`; a new external origin needs a CSP entry there. `connect-src` allows `*.supabase.co` only: a Supabase custom domain would need adding. `style-src` keeps `'unsafe-inline'` because React `style` attributes need it; nothing else is widened (fonts are bundled, the share card uses blob:/data: only).

## Database
Supabase (dev project `fstfuhogvsdaiwpfdmep`). Migrations: `supabase/migrations/` (apply in order).
Security tests: `supabase/tests/` — `npm run test:db` (local, also in CI), or paste a file into the dashboard SQL editor;
it cleans up after itself. Phones join a store as anonymous users, so anonymous sign-ins must be enabled (Authentication → Sign In / Providers) before a phone can enter a store.

## Supabase dashboard setup (owner app auth)
The owner app (`#/owner`) signs in with email/password and PKCE; email links (confirm sign-up,
reset password) return to the app at `/?auth=signup|recovery&code=…`. In the Supabase dashboard:
1. Authentication → URL Configuration → **Site URL**: the deployed Vercel URL.
2. Authentication → URL Configuration → **Redirect URLs**: add `http://localhost:5173/**` (local dev)
   and `https://<vercel-domain>/**` (production).
3. Authentication → Sign In / Providers → Email: turn **Confirm email** on.
4. `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` must also be registered as environment
   variables in Vercel (see Deploy above) — a build that works locally ships with these `undefined`
   if they're missing there.
