# Loan Tracker – Supabase setup

About 10 minutes. You need a free Supabase account and somewhere to host static files (you already have this, since the app is a PWA).

## 1. Create the project
1. https://supabase.com/dashboard → **New project**. Pick a region close to you and save the database password.
2. Wait until the project finishes provisioning.

## 2. Create the database
1. Dashboard → **SQL Editor → New query**.
2. Paste the whole of `supabase/schema.sql` and press **Run**. It is safe to run again later.

This creates:

| Object | Purpose |
|---|---|
| `loans` | one row per lender card (`user_id` → `auth.users`, cascade delete) |
| `installments` | one row per payment; composite FK `(loan_id, user_id)` → `loans(id, user_id)` so an installment can never belong to someone else's loan |
| RLS policies | select / insert / update / delete allowed only where `user_id = auth.uid()`; the `anon` role has no access at all |
| `import_local_data()` | atomic, idempotent import of the old localStorage data |
| `create_loan()`, `replace_user_data()` | atomic "add loan with generated installments" and "import JSON backup" |
| Realtime | `loans` and `installments` added to the `supabase_realtime` publication |

## 3. Configure authentication
Dashboard → **Authentication**:
- **Providers → Email**: enabled (default).
- **URL Configuration**
  - **Site URL**: the URL where you host the app, e.g. `https://loans.example.com/`
  - **Redirect URLs**: add the same URL (and `http://localhost:8000/` if you test locally). Confirmation and password-reset links only work for URLs listed here.
- **Providers → Email → Confirm email**: your choice.
  - On (default): new users must click an emailed link before signing in.
  - Off: new users are signed in immediately. Convenient for a personal app.
- Optional: raise the minimum password length (the app already requires 8+).

> The built-in Supabase mailer is rate-limited (a few emails per hour). For more than a handful of users, configure your own SMTP under **Authentication → SMTP Settings**.

## 4. Connect the app
Dashboard → **Project Settings → API**. Copy:
- **Project URL**
- **anon / publishable key**

Open `index.html`, find this block near the top of the `<script>`, and paste them in:

```js
var SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
var SUPABASE_ANON_KEY = 'YOUR-ANON-OR-PUBLISHABLE-KEY';
```

**Never use the `service_role` / secret key.** The anon key is designed to be public; the database rules (RLS) are what protect the data. The app refuses to start if it detects a service-role or secret key in that file.

## 5. Deploy
Upload the folder exactly as before (Cloudflare Pages, Netlify, GitHub Pages, …). `sw.js` was bumped to `loan-tracker-v2`, so installed copies pick up the update on their next online launch.

`_headers` now also sends a Content-Security-Policy. It allows `https://*.supabase.co` and the jsDelivr script. If you use a custom Supabase domain or self-host, add it to `connect-src`.

To test locally: `python3 -m http.server 8000` in the folder, then open http://localhost:8000.

## 6. First launch
1. Open the app on the device that has your existing data and choose **Create account**.
2. After signing in, the app automatically moves the old `localStorage` data into your account and shows “Moved to your account: …”.
3. The old record is kept on the device under `loanTracker.v1.migrated-backup` (it is never deleted) and is no longer used.
4. Sign in on any other device with the same email and password; changes appear there live.

### How the migration avoids duplicates and data loss
- It runs as one database transaction: either everything is imported or nothing is.
- Every imported row remembers its old local id. Running it again (reload, second tab, retry after an error) skips what is already there.
- If another device already uploaded the same lenders (for example both devices started from the built-in sample data and have different ids), loans with the same name are merged, and installments with the same due date and amount are skipped. On a conflict the cloud value wins.
- The local record is only retired after the app verifies that every loan arrived. If anything fails, it stays untouched and is retried on the next launch.
- A brand-new account starts empty (the old sample data is no longer auto-created).

## 7. Verify the security setup
In the SQL Editor:

```sql
-- both should be true
select tablename, rowsecurity from pg_tables
where schemaname = 'public' and tablename in ('loans', 'installments');

-- 8 policies, all "to authenticated"
select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public';
```

Two-account check: create two users, add a loan in each, and confirm each only sees their own. You can also confirm the anon role is locked out:

```bash
curl "https://YOUR-REF.supabase.co/rest/v1/loans?select=*" \
  -H "apikey: YOUR_ANON_KEY" -H "Authorization: Bearer YOUR_ANON_KEY"
# → permission denied (or [] ), never anyone's data
```

## What changed in the app
- **Added:** sign-in / create-account / forgot-password screens in the existing visual style, persistent sessions, sign-out in the ⋮ menu, a loading screen, error toasts, and a sync status line in the footer (Saving… / Saved / Offline).
- **Unchanged:** every card, calculation, animation, modal, reminder, JSON export / import and clear-all. Edits show instantly (optimistic) and are saved in the background, in order. A failed save shows an error and the screen returns to the saved state.
- **Import backup** now replaces your cloud data in one transaction. **Clear all data** deletes your cloud data.
- **Cross-device sync:** realtime updates, plus a refresh whenever the app returns to the foreground or the network comes back, plus a 60-second safety poll.

## Known limitations
- **Online required to save.** The app shell opens offline, but the data lives in the cloud: when offline you see a warning and edits are not saved (the old version worked offline because it only used local storage). A signed-in cold start while offline shows a retry screen.
- **Collapsed / expanded cards** is a per-device display preference and stays in `localStorage` (it is not loan data).
- **The Supabase library** loads from jsDelivr (pinned to 2.45.4) and is cached by the service worker. To self-host it, download that file to `vendor/supabase.js`, change the `<script src>` in `index.html`, and update `SUPABASE_LIB` in `sw.js`.
- **Name-based merge** during migration is intentional but heuristic: if your old device holds a *stale* copy of a loan whose installments were edited in the cloud afterwards, the old amounts are added as extra rows (nothing is deleted; remove extras in the app).
- **Realtime delete events** are broadcast by Supabase without row-level filtering and contain only a random UUID; the app ignores ids it does not know.

## Installing as an app (PWA)
Serve over HTTPS (any static host does this; `localhost` also works for testing).
- **Android / Chrome:** menu ⋮ → **Install app** (or **Add to Home screen**).
- **iOS / Safari:** Share → **Add to Home Screen**.
- **Updates:** installed copies check for a new version on launch and whenever the app returns to the foreground. When `sw.js` changes, bump `CACHE` in it (currently `loan-tracker-v3`).
- Icons live next to `index.html` (192, 512, maskable 512, Apple touch 180, favicon 32).
