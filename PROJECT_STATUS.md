# Project Status

## Stages
- [x] Plan 1 — day zero + `src/core`
- [ ] Plan 2 — register UI on local preset (code complete; pending real-phone test + Vercel URL)
- [x] Plan 3 — Supabase schema, RLS, RPCs (dev project)
- [ ] Plan 4a — owner app: auth, shop, settings + formula builder, staff/PIN, pairing codes, devices (code complete; pending the manual end-to-end check on the dev project)
- [ ] Plan 4b / stage 1 — phone side (pair, server config + staff, PIN sign-in, server submit, business day, day-change setting; LOCAL_SHOP removed): code complete; pending the manual two-browser check (see Not verified)
- [ ] Stage 2 — live shared closing (open closing per day, per-field LWW writes, offline replay, realtime broadcast + presence, revision-checked submit, owner «Σήμερα» tab): code complete; SQL 010–090 pass on dev; pending the real-device checks (see Not verified)
- [ ] Stage 3 — owner closing history and corrections («Ιστορικό» tab: closings as an append-only version log, range list, day detail with versions + Φάκελος, owner corrections saved as new versions with conflict handling, filing an unsubmitted day): code complete, merged to `main`; «Ιστορικό» is a week view (Mon–Sun, three cards per row on wide screens); SQL 010–110 all pass on dev (run whole in the SQL editor on 2026-11-11, after the three stage-3 migrations); pending the manual browser check (see Not verified)
- [ ] Stage 4 — store link entry (a permanent store link / QR / code replaces the single-use pairing code; name + PIN on the phone; silent re-join with the stored key; owner «Αφαίρεση» and «Νέος σύνδεσμος»): code complete, merged to `main`; migrations `…0003_today_save_and_submit_revision` and `20261112000001_store_join_keys` applied to dev on 2026-11-11; SQL run: 010–120 all pass on dev (2026-11-11, after both migrations; 010 via the connector, 020–120 in the dashboard SQL editor, run by the user); pending the real-device check (see Not verified). **The deployed client must be the stage-4 build: the old pairing calls no longer exist on dev.**
- [ ] Stage 5 — multiple closings per day (closings numbered 1..6, the live closing = the highest, an explicit «Έναρξη Nου κλεισίματος» by a cashier, cash mode `separate`/`running`, plan pinned per day, history/corrections/suggestions per closing, the day result in the history model): code complete on branch `stage-5-multi-closing` (head `affc2d6` before the docs commit); migrations `20261117000001_multi_closing` + `20261117000002_multi_closing_history` **applied to dev 2026-11-17** (versions 20261117004655 / 20261117004755); SQL tests 170, 180, 080, 090, 100, 110, 130, 160 pass on dev; nothing seen in a browser or on a phone (see Not verified). **Deploy this branch's client together with the applied schema** (the history payload shapes changed).
- [ ] Stage 6 — shop roles (per-shop `manager` and `accountant` next to the owner; email-bound invite links `#/owner/invite/<token>`, accepted by the invited account; «Συνεργάτες» card in «Ρυθμίσεις»; tabs and actions by role; every owner-side function and table policy guarded by role in SQL; office-side names (the manager's name, not «Ιδιοκτήτης») in fields, versions and `last_submit`; per-person «Σήμερα» queue `office:<uid>`): code complete on branch `stage-6-roles`; migrations `20261117000003_shop_roles` + `20261117000004_office_names` applied to dev 2026-11-17 (`shop_roles` 20261117215157, `office_names` 20261117215259, from the repo files after a check that every re-created body equals its latest source apart from the role guard / name expression); SQL tests 010–200 all pass on dev (each pasted through the connector with comment lines stripped; realtime partitions present and the realtime blocks of 080/090/170/200 made to raise instead of skip, so none skipped); Vitest 1020/1020, typecheck and build clean; nothing viewed in a browser (see Not verified). **Apply both migrations together, before the client ships.**
- [ ] Stage 7 — hardening (branch `stage-7-hardening`): installable offline app with an update notice, month report with Excel files, and the audit rounds of 2026-12-24 (phone/register, owner area, database, visual). Migration `20261224000001_audit_fixes` applied to dev 2026-12-24 (`audit_fixes`, 20261223230637). Not pushed or deployed; pending the real-device checks (see Not verified)
- [ ] Plan 5 — deploy (closings, suggestions and history landed earlier, the PWA in stage 7)

## Product decisions
- 2026-11-07: Αποβάρα removed from the register (menu item, `#/tare` route, TareScreen). `tareItems`
  stays in `ShopConfig`, the owner settings section and `src/core/tare.ts`, but nothing on the phone
  uses it. Bring it back or remove the field fully later; removing it fully needs a `schema` bump.

## Issues carried over from tameioV2 (fixed by design; verify when the owning code lands)
| ID | Issue | Fix | Status |
|---|---|---|---|
| H1 | Greedy envelope reports shortfall when an exact combination exists (50 + 3×20 for 60€) | fixed in core (planEnvelope); UI wiring in Plan 2 | fixed — exact planEnvelope in Φάκελος sheet |
| H2 | Envelope logic duplicated, reads totals back from DOM text | single `planEnvelope`, fed `evaluateTotals` | fixed — one planEnvelope fed by deriveClosing |
| M1 | Reset clears date, leaves stale tare/Φάκελος state | Plan 2 | fixed — resetInputs keeps staff/date/mode |
| M2 | Φάκελος result stale after edits | Plan 2 | fixed — modal sheet reads live derived state |
| M3 | `"5-3"` read as 5; negatives accepted | fixed in core (parseAmount/sanitizeAmountInput); UI wiring in Plan 2 | fixed — sanitize on input + deriveClosing validation |
| L1 | Expense descriptions injected via innerHTML | React text rendering (Plan 2) | fixed — React text rendering, no innerHTML |

## Core findings (Plan 1 review)
Whole-branch review of `src/core` for safety against configs/closings read back as JSON (jsonb).
Continues the severity scheme above (H1, H2, M1–M3, L1).

| ID | Issue | Fix | Status |
|---|---|---|---|
| H3 | `validateConfig` assumed a well-typed `ShopConfig`; a malformed JSON-parsed config (wrong primitive types, missing arrays, bad ref kinds) could throw a `TypeError` instead of reporting errors | `validateConfig(config: unknown)`, structural checks first, new `bad_shape`/`bad_label` codes, `isShopConfig` guard | fixed — config JSON validation (F1) |
| H4 | `evaluateTotals` trusted `ClosingInputs` shape; bad counts/amounts (negative, fractional, NaN, string) from JSON could produce wrong or `NaN` totals silently | `validateClosingInputs` (`bad_count`/`bad_amount`/`too_many_expenses`), `ClosingInputsInvalidError`, called from `evaluateTotals` after `validateConfig` | fixed — closing inputs validation (F2) |
| H5 | `planEnvelope`'s exact DP allocates `O(n·T)` memory/time with no upper bound; a very large or attacker-supplied target could exhaust memory or hang | `MAX_UNITS` (400 000, ≈20 000€ at 5c units) caps the DP; above it, largest denominations are pre-taken greedily first, then the exact DP runs on the bounded remainder (best-effort above ~20 000€) | fixed — envelope size cap (F3) |
| L2 | No schema/version identifier on stored shapes; a future format change would have no way to distinguish old rows from new | `schema: 1` added to `ShopConfig` and `ClosingInputs`, required by both validators | fixed — schema version (F6) |
| L3 | `core-purity.test.ts` only matched `from '...'`/`import('...')` specifiers and used a string-prefix containment check that a sibling directory (e.g. `src/core-x`) could satisfy without truly being inside `src/core` | Also scans bare side-effect `import '...'` and `require(...)`; containment now via `relative()`/`isAbsolute()`. Verified manually with two probe files (removed after) | fixed — purity test gaps (F5) |
| L4 | `joinJuicePreset` was a plain mutable object; any consumer could mutate the shared shop preset in place | `deepFreeze()` (local to `presets.ts`) freezes it and every nested array/object recursively; kept the exported type as `ShopConfig` (not `Readonly`/`DeepReadonly`) since that would break callers expecting mutable array fields | fixed — mutable preset (F5) |
| L5 | Dev dependencies (TypeScript 7, Vitest 5) are on unpinned new majors | `package-lock.json` + `npm ci` in CI protect against silent upgrades; still worth pinning explicitly later | open |
| L6 | `CHANNEL_TYPES` order (`cash_extra, card, delivery, noncash_other`) is arbitrary and drives default-totals term order and any future channel-type picker UI | Fix together with the Plan 2/4 channel-type picker, once the UI dictates the natural order | open |
| L7 | Missing edge-case tests: `maxExpenses` 0/30 boundaries, a 3-level `totalOrder` dependency chain, a frequency tie-break case in `suggestExpenseDescriptions` | Add when the owning feature (Plan 2 config UI / suggestions UI) lands and exercises these paths for real | open |
| L8 | `evaluateTotals` calls `totalOrder` a second time after `validateConfig` already checked for cycles; its `if (!order.ok) throw` branch is unreachable in practice | Kept deliberately — TS needs the second `totalOrder` call itself (not just the throw) to get `order.order`, and the `.ok` narrowing to read `.order` safely | open (by design) |
| L9 | `presets.ts`'s `euros()` converts float literals (e.g. `6.3`) to cents with `Math.round(v * 100)`; float rounding could in principle round the wrong way | Moot: the hardcoded supplier list and `euros()` were removed (see M4) | closed — no longer applies |
| M4 | Expense suggestions came from a hardcoded supplier list (Join Juice's V2 `EXPENSE_HISTORY` in the preset, `seedSuppliers` in every config) — wrong for a product, since supplier names differ per shop | Removed `seedSuppliers` from `ShopConfig`, validation and the preset. New `buildSupplierHistory(pastExpenses)` learns per shop from submitted expense lines (grouping ignores case/accents/spaces/final sigma, most recent spelling shown, 30 most recent amounts per supplier). Wiring: Plan 2 local submissions, Plan 5 `expense_suggestion_data` | fixed in core; wiring in Plans 2 and 5 |
| L10 | `formatKg` (tare.ts) is undefined/wraps for negative `grams` | `netWeightGrams` already returns `null` for any negative result, so `formatKg` never receives one in practice; unreachable via the current call path | open |
| L11 | ΚΕΡΜΑΤΑ (`cash_extra` channel type) counts toward ΜΕΤΡΗΤΑ (`cash`) but is never in the counted till, so Φάκελος (fed by `cash`) can report a shortfall equal to the ΚΕΡΜΑΤΑ amount even when the till is exact | This is tameioV2's existing behaviour, reproduced intentionally for parity; revisit the ΚΕΡΜΑΤΑ/Φάκελος relationship once Plan 2's UI defines how it should be presented | open — V2 behaviour, revisit with the owner app (Plan 4) |
| L12 | Φάκελος shortfall subtitle wording (P1) | Now shows what goes in plus the target ("70,00€ σε 2 κομμάτια · στόχος 80,00€") instead of pairing the target with the actual piece count | fixed — Φάκελος subtitle in Plan 2 register UI |
| M5 | `validateConfig` did not detect duplicate tare product names (P2) | Rejects duplicate names since they'd get identical labels in Αποβάρα | fixed — duplicate tare product names check |
| M6 | Staff screen rows and rename handling (P3) | Rows keyed by name (an unfinished rename survived removing another row); empty renames are ignored; the ⋯ menu closes on Escape/outside tap | fixed — staff screen row keying and rename logic |
| L13 | Suggestion chips touch target size (P4) | Raised from system default to 44px for reliable tapping | fixed — suggestion chips 44px touch targets |

## Final-review fix wave (Plan 2)
Whole-branch review after all 14 Plan 2 tasks landed. Continues the severity scheme above.

| ID | Issue | Fix | Status |
|---|---|---|---|
| H6 | `saveSubmission` reported `'duplicate'` (treated as a successful save) for any id collision, even when the stored inputs differed — a closing that reused a stale/colliding draft id was silently discarded, losing data | Compares inputs: same id + same inputs → `'duplicate'` (idempotent retry); same id + different inputs → `'conflict'`, nothing written. `RegisterScreen` retries once under a fresh id on `'conflict'` | fixed — data-loss bug (F1) |
| M7 | Error hint text sat visually next to an invalid field but was never programmatically associated with it, so a screen reader announced "invalid" without saying why | `AmountField` takes `describedBy`; `CountCard`/`ChannelsCard`/`ExpensesCard` id their error hint and wire `aria-describedby` | fixed — a11y (F2) |
| M8 | `.field` `min-height` was 40px, below the 44px minimum touch target for a phone-first app | Raised to 44px | fixed — a11y (F3) |
| M9 | Sheets had no visible close control and never moved focus on open/close, stranding keyboard and screen-reader users | `Sheet` adds a ✕ "Κλείσιμο" button, focuses the dialog on mount, restores the previously focused element on unmount | fixed — a11y (F4) |
| L14 | Importing the unsplit `@fontsource/inter/{weight}.css` pulled in every unicode-range subset (cyrillic, vietnamese, etc.), bloating the font payload on a slow iOS connection during share | Import only the `greek-*`/`latin-*` subsets for weights 400/500/600/700 | partially fixed — fonts (F5); pre-rendering the share image itself was deferred (see below) |
| L15 | F5 also proposed pre-rendering the share image ahead of time to reduce iOS share fragility further | Deferred until a real-iPhone test shows Web Share / `html-to-image` actually failing there — no evidence yet it's needed | open — revisit after real-phone test |
| L16 | A tab left open overnight keeps a stale in-memory business date / draft: nothing re-checks "is this still today" or expires the draft while the app stays open (only `DRAFT_TTL_MS` on reload) | Needs a running-app staleness check, not just a load-time one | fixed (stage 7) — an open view reloads when it becomes visible and every 10 min |
| L17 | `saveDraft` failures (e.g. storage quota) are silent — no UI notice, unlike `saveSubmission`'s explicit failed-save alert | Not yet designed | closed — the code is gone (drafts are no longer stored on their own) |
| L18 | `RegisterScreen.save()` treats any non-`'failed'` result as success, so if the retry after a `'conflict'` also hit `'conflict'` the form would reset and report "saved" with nothing stored | Needs two `crypto.randomUUID()` collisions in a row — negligible; tighten the guard to `saved \| duplicate` when Plan 5 moves saving to the server RPC | closed — the code is gone (saving is the server submit) |

## Database findings (Plan 3 review)
Whole-branch review of Supabase schema, RLS policies, and RPCs for security. Continues the severity scheme above.

| ID | Issue | Fix | Status |
|---|---|---|---|
| M10 | Security tests for an anonymous session carrying an owner's id, and for a paired phone, only checked some tables — no assertion that other sensitive tables were empty | Widened so each asserts zero rows on shops, shop_configs, staff, devices and closings (supabase/tests/010) | fixed — table coverage in RLS tests |
| M11 | Internal helpers `private.is_anonymous` / `require_owner` / `check_config` / `check_pin` were callable by any signed-in user — unnecessary exposure (no side effects found) | Revoked (migration 20260929000002b); only `private.is_shop_owner` stays callable because row-level security policies need it | fixed — internal helper revoke |
| L19 | `set_staff_pin` gives the same `not_owner` answer for a non-existent and a foreign staff id — no way to probe ids, but the absence of a test left this susceptible to regression | Pinned by test T7b in supabase/tests/020; also T11 proves the helper revoke | fixed — no-existence-oracle test |
| H7 | `publish_config` with a null expected version skipped the version check (`v_current <> null` is null, never true), so it silently overwrote whatever version was current | Null now raises `version_conflict` (migration 20260929000005); test T3b in 020 | fixed — null version guard |
| M12 | `"schema":"1"` (a string) passed the config/inputs checks because `->>` reads both as the text `1` | `check_config`, `inputs_shape_ok` and the `shop_configs` CHECK compare `-> 'schema'` with `'1'::jsonb`; tests T2c (020) and T12 (040) | fixed — schema is a JSON number |
| L20 | `business_date` was unbounded, so a far-future closing would pin its suggestions forever | `submit_closing` returns `bad_inputs` outside [today−7, today+1]; `expense_suggestion_data` ignores dates after today+1; test T12 (040) | fixed — business-date bounds |
| L21 | Huge JSON bodies are parsed before the 64 KB size check | Needs an API-gateway body limit | open — Plan 5 |
| L22 | Dashboard "Exposed schemas" must be only `public`, `graphql_public` (never `private`) | Check in the dashboard before Plan 5 deploy | open — Plan 5 |
| L23 | Overlong shop/staff names fail with raw CHECK messages | Plan 4 UI validates 80 (shop) / 40 (staff) chars before calling | fixed — owner app checks 80/40/60 before calling (limits.ts) |
| L24 | The `unique_violation` handler in `create_staff` isn't scoped to the name constraint | Only one unique constraint can fire today; scope it if another is added | open |
| L25 | PIN hashes use bcrypt cost 8 | A 4-digit PIN is brute-forceable offline at any cost; the lockout is the real defence | open — accepted |
| L26 | Expired pairing codes are never deleted | Add a cleanup (cron or on create) | fixed — create_pairing_code deletes the shop's expired/used codes (migration 20260929000006) |
| L27 | Lockout history isn't kept, so an owner can't see a slow brute force | Consider a `lockout_count` in Plan 5 | open — Plan 5 |
| L28 | A retry after the owner changed a staff member's PIN/active flag returns an error although the closing was stored | Plan 5 UX: treat as "maybe saved", show history check | open — Plan 5 |
| L29 | Protection of the read-only (GET RPC) path relies on `FOR UPDATE` in `check_staff_pin` (documented in the migration; no SQL test possible) | Plan 5: HTTP-level lockout test incl. GET and `Prefer: tx=rollback` | open — Plan 5 |

### Open decisions for Plan 4
- Shop rename: there is no update grant on `shops.name` — add one or an RPC. → done (grant + policy).
- Unlock a staff member without changing the PIN (today only `set_staff_pin` clears a lockout). → done (`unlock_staff`).
- Telling "revoked" from "not paired" on the phone: a `device_status()` RPC, or document `verify_staff_pin(null, null)`. → moved to Plan 4b.
- Device label in closing history: `closings.device_user_id` has no FK to `devices`. → moved to Plan 5; still open after stage 3 (history shows the author's name only).

## Stage 1 findings (phone sign-in + server submit)
Whole-stage review round by round (Tasks 1-8). Continues the severity scheme above. Fixed items keep their "why".

| ID | Issue | Fix | Status |
|---|---|---|---|
| H8 | `submit_closing` checked the business day before the idempotency key, so a retry whose first response was lost across the day change errored (`wrong_day`) on an already stored closing | Key lookup now runs before the day check (migration `20261107215127_submit_retry_before_day_check`); test T9 in 070 | fixed — but only a fresh same-device session re-sending the old key reaches it; the stage-1 client cannot (see L48) |
| H9 | After `signed_in` from offline, or after `wrong_day`/`session_invalid`, the gate kept a stale cached context (old business date, session `shopId` `''`) | One reload path: gate re-enters `loading` and re-runs `context()` when offline / date or shop mismatch / those server errors (also clears the stored session) | fixed |
| M13 | Register reused the idempotency key after a successful submit, so a deliberate resubmit would collapse into the old row | Key kept only for unacknowledged attempts; dropped after success | fixed |
| M14 | Dev project had migration `session_submit_inputs_fix` applied without a repo file (drift) | Repo file `20261107214213_session_submit_inputs_fix.sql` added with dev's exact version and name (idempotent create-or-replace); the idempotency fix ships as a separate later migration. Dev history versions are Supabase-chosen timestamps, not the plan's file names | fixed - note: replaying from the repo reproduces dev's history |
| L30 | Concurrent sign-ins of two staff on one phone could leave two live sessions | Lock the devices row before revoking in `staff_sign_in` | fixed by `20261114000003_pin_lockout` (`check_staff_pin` locks the device row first); closed in stage 7 |
| L31 | `set_day_change_time(null)` raises a raw not-null error instead of a named one | Add a named error + map it | fixed (stage 7, `…audit_fixes`: `bad_day_change_time`, also for 24:00) |
| L32 | No SQL test that phones cannot call `private.staff_session` | Add to 060 | open |
| L33 | Day-change time inside a DST gap/overlap resolves by Postgres default | Decide a rule if a shop picks 03:xx | fixed (stage 7, `…audit_fixes`): the day starts at one instant; walked minute by minute over both clock changes in 210 |
| L34 | Re-pairing a phone to another shop leaves old-shop sessions unrevoked (unusable, untested) | Revoke on re-pair + test | fixed — stage 4: `join_shop` revokes the phone's staff sessions when it switches store (120 T6) |
| L35 | Owner-kind author with a non-uuid id relies on OR short-circuit before the uuid cast | Make the guard explicit | closed — executed on Postgres: a non-uuid owner id gives no cast error |
| L36 | Schema-2 cents only checked as a number in SQL (not integer / non-negative) | Tighten SQL and keep the TS validator in step | open, accepted — needs a hand-made request by a signed-in cashier; the version then shows «Δεν διαβάζεται» |
| L37 | No SQL tests for a deactivated-staff author or an owner author with an id | Add to 070 | open |
| L38 | Draft `isAuthor` accepts staff id `''` (validator needs non-empty), so `evaluateTotals` could throw on such a stored draft | Draft `isAuthor` now requires a non-empty staff id, the same rule as `validateClosingInputs` (a stored draft that breaks it is discarded on load); test in draft.test | fixed — final-review wave |
| L39 | `deriveClosing` does not guard expense id > 64 chars | Guard or cap id length | open |
| L40 | `submitBlockReason` keeps an unused `draft` param; old unauthored lines still block submit | Clean up signature; decide migration of old drafts | open |
| L41 | `suggestionData` `Number(cents)` may yield NaN on a malformed row | Rows whose cents is not a safe non-negative integer (NaN, null, `''`, fractional, negative, huge) are skipped in `device.ts`; test in deviceApi.test | fixed — final-review wave |
| L42 | Postgres 42501 not raised as `not_a_device_session` maps to `unknown`; PGRST/session-code branches of `mapDeviceError` and `getSupabase` memoisation untested | 42501 → `not_a_device` (device functions are granted to `authenticated` only, so an anon caller gets 42501); PGRST301/303 and session-code branches now tested | fixed except `getSupabase` memoisation (still untested) |
| L43 | Gate shows non-network `load_failed` as offline; `config_mismatch` is a gate no-op (manual reload needed); reload briefly shows «Φόρτωση…» and unmounts sign-in/register (drafts persisted) | load_failed distinguished (see H10). Still open: RELOAD on config_mismatch; the «Φόρτωση…» flash on reload | partly fixed — the «Φόρτωση…» flash of an offline re-check is gone (stage 7); a `config_mismatch` reload is still manual |
| L44 | Revoked-phone test does not assert `clearCachedContext`; `phoneLocal` lacks a `clearCachedContext` test | Add assertions | open |
| L45 | Unconfigured screen shows env var names to cashiers; PairScreen owner-confirm persists if the code is edited | Hide names behind dev flag; reset confirm on edit | fixed (stage 7) — plain text on screen, the variable names only in the console; the owner confirmation resets on edit |
| L46 | `CashierSheet` lives in `HeaderMenu.tsx`; dead fallback `?? newId()` in submit | Move / remove | open |
| L47 | Day-change settings screen: error test asserts only truthy text; load-error/retry and disabled-when-unchanged untested; loading state not a Card; `formKey` remount drops a typed time; import order | Add tests, polish | open |

## Final-review fix wave (stage 1)
Whole-branch review after all 8 stage-1 tasks. Continues the severity scheme above.

| ID | Issue | Fix | Status |
|---|---|---|---|
| H10 | A browser with no auth session but a cached context was stuck: owner signs in on the paired browser (unpairs it) then out; on reload `device_context` ran as anon → 42501 → `unknown` → the gate showed the previous cashier's register "offline", and «Αλλαγή ατόμου» could never reach pairing. A fresh browser hit the same path (→ «Δεν υπάρχει σύνδεση») | `PhoneApp` load calls `session()` first: `null` → `loaded ctx:null` → pairing, stored session + cached context cleared. 42501 → `not_a_device`. Only `network` falls back to the cache; any other failure is the new `load_error` gate (message + «Δοκίμασε ξανά», no cached register). Tests in gate/phoneApp/deviceErrors | fixed |
| H11 | An offline register never came back online: nothing re-ran `context()`, so Υποβολή stayed disabled until a manual page reload | Gate `retry` event moves offline states (and `load_error`) to `loading`, the one reload path. Triggered by the `online` event, the page becoming visible (only while offline), and a «Δοκίμασε ξανά» button on the «Εκτός σύνδεσης» banner. The register's draft is flushed as it unmounts (M15). Tests in gate/phoneApp | fixed |
| H12 | A day change silently deleted the typed, unsubmitted draft (`loadDraft` removed any draft of another date) | `loadDraft` moves it to a per-shop `unsent` key (latest only) and the register shows once «Η ημέρα άλλαξε πριν υποβληθεί το κλείσιμο της DD/MM. Ενημέρωσε τον ιδιοκτήτη.». A draft exactly as the server last acknowledged it (`markDraftSubmitted`) is dropped silently — otherwise every normal day (submit, keep the draft, next morning) would raise a false alarm. The owner cannot read the unsent draft yet (Plan 5). Tests in local/app | fixed — superseded in stage 2 (R14: the draft is derived from the live closing; `loadDraft`/`useDraftAutosave` were removed) |
| M15 | `useDraftAutosave` dropped the pending 300 ms save when the register unmounted (sign-out is covered by `persistDraft`, but a gate reload or unpair was not) | The hook flushes a pending save on unmount; test in useDraftAutosave.test | fixed — superseded in stage 2 (R14: the draft is derived from the live closing; `loadDraft`/`useDraftAutosave` were removed) |
| L48 | CLAUDE.md claimed the repeat-before-`wrong_day` path (H8) covers a retry lost across the day change; the stage-1 client cannot reach it — its previous-day token is `session_invalid` first, and the key is forgotten with the register. 070 T9 actually simulates a fresh same-device session re-sending yesterday's key | Doc-only: CLAUDE.md and the T9 comment corrected, no SQL change. User-visible mitigation: the H12 notice (the closing is kept aside and the cashier tells the owner) | superseded in stage 2 (R14: no kept-aside draft any more; the live closing replaced it) |

## Residual fixes (stage 1, after the final-review wave)

| ID | Issue | Fix | Status |
|---|---|---|---|
| H13 | An offline paired phone whose stored access token had expired was unpaired and its caches wiped: auth-js `getSession` refreshes an expired token first and, when the refresh fails (offline), returns `{session:null, error}` while the refresh token stays stored; `device.ts` read only `data`, so `PhoneApp` took it as "no auth session" → `loaded ctx:null` → pairing, stored staff session + cached context cleared. Next morning, offline, the cashier lost the register | `DeviceApi.session()` now returns `DResult<{anonymous} \| null>`: `ok` + `null` only when getSession succeeded with no session; a returned or thrown error is a failure ("couldn't tell", mapped by `mapDeviceError`). `PhoneApp` load unpairs only on definite no-session; a failed lookup falls through to `context()` (offline → cached register). `pair` returns the lookup error instead of signing in anonymously over a session it could not identify (could be an owner's). Tests in deviceApi/phoneApp | fixed |
| L49 | An empty, never-typed draft left over from the previous day raised the day-change notice («Η ημέρα άλλαξε…») — a false alarm every morning a register was opened and not used | `loadDraft` drops silently a stale draft whose entries, channels and expense fields are all empty/whitespace (it also does not replace an already kept-aside draft). Test in local.test | fixed — superseded in stage 2 (R14: the draft is derived from the live closing; `loadDraft`/`useDraftAutosave` were removed) |

## Stage 2 findings (live shared closing)
Whole-stage review task by task (Tasks 1-8) plus the Task 9 verification run. Continues the severity scheme above. Fixed items keep their "why".

| ID | Issue | Fix | Status |
|---|---|---|---|
| H14 | `closing_field_ok` treated a NULL predicate as valid and accepted extra properties, so a crafted value could bypass the expense cap and store arbitrary JSON | Strict exact-key-set check that never returns NULL (migration `20261108000001b_open_closing_validation`); T4b in 080 | fixed |
| H15 | Clients could insert any row into `realtime.messages` for their shop topic, so a phone could forge a `field`/`submitted` broadcast | Insert policy restricted to `extension = 'presence'`; field/submitted broadcasts only come from `realtime.send` inside the definer functions (R7) | fixed — exercised on dev in 080 once partitions existed (see M16) |
| H16 | Un-removing an expense line skipped the `maxExpenses` check (inverted condition), so the cap could be exceeded | Fixed in `20261108000001c_open_closing_unremove_cap`; T5/T7 un-remove cases in 080 | fixed |
| H17 | Any owner-added expense line blocked every phone submit (`bad_inputs`: the stage-1 rule allowed only staff authors) | `submit_closing` accepts an expense `addedBy` equal to the stored author of its `e:<id>` field (owner or staff); migration `20261108000002b_live_submit_owner_lines`; T9 in 090 (R10) | fixed |
| H18 | A persisted pending edit with `baseVersion = null` replayed after a remount skipped the stale check and silently overwrote a newer value | Persisted null-base items get a base from the reloaded snapshot before replay | fixed |
| H19 | `openShopChannel` reused a dying same-topic channel on close→reopen (StrictMode), then hung or left the channel offline | Wait for the old channel to leave (3 s give-up, then retire it); one live channel per shop is a documented caller rule | fixed |
| H20 | A halted engine (error the gate ignores) left the cashier stuck with no retry and a misleading «Χρειάζεται σύνδεση» | `restart()` on `useLiveClosing`; accurate reason text; presence pill a11y | fixed |
| M16 | Realtime broadcast and the presence-only insert policy were never exercised against a real Realtime project: on dev the 080/090 broadcast and policy blocks were SKIPPED (no `realtime.messages` partitions). Partitions now exist (5 daily partitions, 2026-11-09…13) and 080/090 ran them for real on 2026-11-10 (message counts, payloads, forged-broadcast refused, presence accepted). A real WebSocket client subscribing to the private channel has still never run | Needs the real-device check below. Partitions are created and expired (3 days) by the Realtime service; if the service is idle for days `realtime.send` only logs a WARNING and a skipped-on-partition run would hide it | open |
| M17 | Pending-edit queue, snapshot and entry mode are shared between owner and phone in one browser (same `openClosing` keys per shop) | The queue is now per author (H21): each engine sends only its own items. Snapshot cache and entry mode stay shared (same shop, same day) | open (snapshot/entry mode only) |
| M18 | `d:`/`c:` keys are not checked against the pinned config server-side, and removed expense lines are unbounded, so a hostile cashier could grow the snapshot | Bound field count / check against config in a later migration | fixed by `20261114000005_closing_field_limits`; the size of `order` bounded in stage 7 |
| M19 | `(config->>'maxExpenses')::int` can raise on a bad config; `open_closing_for` on a shop with no config raises a not-null error instead of `{ok:false}` | Guard both; configs are validated on publish so this needs a hand-edited row | fixed for `maxExpenses` (`20261114000007`); a shop without a config is not reachable through `create_shop` — closed |
| L50 | Network retry in the sync engine is a fixed 3 s with no backoff | Add backoff + jitter | open |
| L51 | The submit revision proves the client saw the latest fields, not that `p_inputs` equals the merged fields (same trust as stage 1) | Server could recompute inputs from the fields; deferred | open |
| L52 | Owner Greek error message is carried in `DeviceError.unknown.detail` and `TodayScreen` shows `detail` raw; toast/banner/retry logic is duplicated in `TodayScreen` instead of a shared hook | Typed owner error code; extract a hook | open |
| L53 | SQL tests: 090 T5 `(r->>'repeat')::boolean` NULL-skips if `repeat` is missing; no test that refused `draft_changed`/`config_mismatch` leaves `last_submit` untouched; no stale test on a not-yet-existing key; the anon check runs as postgres with an anon JWT; 090 T9 variable `nikos_a` holds Ελένη's id; no `num_nonnulls(updated_by_staff, updated_by_owner) = 1` check | Tighten when the tests are next touched | open |
| L54 | Same-key retry of an owner-line submit after the day changed returns `bad_inputs` instead of `repeat` (the author check runs before the new day's closing has the line). The client never re-sends an old-day key (its token is `session_invalid` first) | Move the key lookup before the author check | fixed — the key lookup runs before the day, closing and line checks; closed in stage 7 |
| L55 | `applyServerField` ignoring an older field did not advance the local revision (heals through `draft_changed`); `isExpenseMeta` is stricter than SQL on `addedBy`; `loadSnapshot` accepts `config: null` (validated elsewhere) | Revision part fixed with H22 (an old field numbered `revision + 1` now advances it); the guards remain | open (guards only) |
| L56 | Edits typed between `wrong_day` and the resync are tagged with the old date and dropped with the offline notice; `SubmitSheet` follow mode enables the button before the `draft_changed` resync lands (self-healing extra `draft_changed`); no `connecting` state between a channel error and rejoin | UI polish | open |
| L57 | The spin guard in `openShopChannel` (3 own removals) falls back to reusing a registered channel — only after 3 server leave errors or a contract violation | Accept | open |
| L58 | Stage-1 local keys `draft`, `draft-submitted`, `unsent` linger on devices (nothing reads them) | Optional one-time cleanup | open |
| L59 | An old-day draft that stage 1 kept aside under `unsent` is no longer surfaced; the stranded text stays in storage only (R14) | Accepted: the live closing replaced it | open |
| L60 | The owner Today view has no suggestion history (empty suggestions) | Fetch an owner-side history later | open |

### Final whole-branch review (stage 2)
| ID | Issue | Fix | Status |
|---|---|---|---|
| H21 | The pending queue was per shop, not per person: cashier A's unsent edits (signed out offline, or inside the debounce/in-flight window — `signOut` did not wait) replayed with cashier B's token, so the server recorded B, an offline-created expense line got `addedBy = B`; the ack then wrote the client's `addedBy {A}` into the snapshot, B's broadcast (equal version) was ignored, and every Υποβολή failed `bad_inputs` with no resync. Same for owner/phone in one browser | (a) `PendingEdit.author` (staff id / `'owner'`); an engine holds, shows and sends only its author's items; `savePending` keeps other authors' items (read-modify-write), drops theirs of past days; untagged stored items are dropped (decision: they cannot be attributed). (b) Sign-out `drain`s first (flush + wait ≤ 3 s, `SIGN_OUT_DRAIN_MS`; at once when offline/halted) then signs out; leftovers stay hidden under A. (c) `set_closing_field`/`owner_set_closing_field` return the stored `value` (`20261108000003_live_fixes`) and the ack applies it (shape-checked; else the sent value). Tests: openClosing, syncEngine «I1», liveRegister «I1» ×2, 080 T5/T7 ack value | fixed |
| H22 | The submit revision could run ahead of the snapshot: `applyServerField`/the ack took `max(revision)`, so when A's ack (rev 6) arrived before B's broadcast (rev 5) — or rev 5 was lost — Υποβολή in that window was accepted without B's box | +1 rule: the revision advances only on exactly `revision + 1` (ack or broadcast, independent of whether the field was newer); a gap applies the field, keeps the revision and resyncs. Tests: merge «+1 rule», syncEngine «I2» ×4 (ack gap, lost broadcast, in order, late superseded) | fixed |
| M20 | Owner writes had no date, so an edit typed on yesterday's «Σήμερα» screen landed on today's closing | `owner_set_closing_field(shop, date, …)` (old signature dropped) → `wrong_day`; OwnerApi passes the snapshot date; `todayWriter` keeps `wrong_day` (engine: drop + notice + resync); `mapError` + Greek owner message. Tests: 080 T7 (yesterday/tomorrow/null, nothing written), todayWriter, liveRemote, today «M1» | fixed |
| M21 | At startup an online phone briefly showed yesterday's cached closing; anything typed was tagged with the old date and dropped | RegisterScreen treats a cached snapshot of another business date as no snapshot while the gate is online. Test: liveRegister «M2» (fails without the fix) | fixed |
| M22 | «Σήμερα» had no Φάκελος breakdown (spec: same numbers, totals and Φάκελος as the register) | Reuses `BottomBar` (no Υποβολή without `onSubmit`) + `EnvelopeSheet` over the same `planEnvelope` result. Test: today «M5» | fixed |
| M23 | Realtime authorization is checked at channel join (and token refresh), not per message: a revoked device / deactivated cashier / expired session already joined keeps receiving broadcasts until rejoin or token refresh; an idle phone keeps yesterday's numbers after the day change until a resync | Known limit, documented in CLAUDE.md (writes are refused at once). Options: server-side kick on revoke, a day-change timer that resyncs | partly fixed — the idle view resyncs (stage 7); authorization at join time stays an accepted Realtime limit |
| M24 | An owner signing in on a paired phone's browser leaves the register mounted-but-hidden, so «Σήμερα» for the same shop opens a second channel on one topic (the clash documented in `live.ts`) | Known limit; unmount the register while the owner area is open, or share one channel | open |
| L61 | Presence names are self-declared by clients (a client can show any name in a box tag) | Cosmetic only; nothing trusts presence | open |
| L62 | Sign-out waits up to 3 s for unsent edits (`drain`); if they could not be sent (offline/timeout) sign-out proceeds with no notice — they stay queued under that cashier, replay on that cashier's next sign-in the same day, and are dropped silently the next day | Add a warning when `drain` returns false | fixed (stage 7) — the sheet stays, says how many boxes are unsent and asks |
| L63 | During the sign-out drain (now up to 3 s) closing and reopening the CashierSheet resets its local `busy` guard, so a second drain + `signOut` can run; boxes stay editable during the drain | Lift the in-progress flag above the sheet | fixed (stage 7) — the in-progress flag lives in the register |
| L64 | A write still in flight when the drain times out is not cancelled and may land after `staff_sign_out` (ignored after dispose or counted as a stale-equal ack on replay; no loss found, untested) | Test it, or abort in-flight writes on sign-out | open |
| L65 | A few phoneApp gate tests fail intermittently (~1 in 15 full runs), already on `fa50962` before the final fixes | Find the timing dependency in the gate tests | open |

## Stage 3 findings (owner closing history and corrections)
Whole-stage review task by task (Tasks 1-7); the Task 8 verification run found nothing new. Continues the severity
scheme above (no High findings this stage). Fixed items keep their "why"; the minors the reviewers deferred are grouped by area.

| ID | Issue | Fix | Status |
|---|---|---|---|
| M25 | The first 100 test could not tell the `seq` rule from the forbidden `created_at` order: both submissions got the same `now()` inside one transaction, so T1/T8 would pass under either | 100 backdates the second submission by an hour (and asserts it is older by `created_at`), so the current version, list, day and suggestions assertions only pass under `seq` | fixed — commit `eaaad73` |
| M26 | `owner_save_closing` ran the idempotency lookup before taking its locks: two same-key calls in flight both missed it, and the second one (once it got the lock) answered `closing_changed` instead of `repeat` although its correction was stored | Migration `20261111000002b_owner_save_closing_relock` repeats the lookup right after the advisory lock and `open_closings … for update` (the early lookup stays); applied to dev as `owner_save_closing_relock`; 110 and 100 re-run whole | fixed — but the interleaving itself is untested (L73) |
| M27 | The day screen kept `editing` when another version was selected (the editor could sit next to an older version) and read `day.configs[id]` without an own-property guard | The editor replaces the version list while open and always starts from the current version; `configOf` uses `Object.hasOwn` | fixed — Task 7 |
| M28 | The history date range was lost on every list → day → «← Ιστορικό» round trip: `HistoryScreen` unmounts while a day is open and remounted fetching `(null, null)` (last 30 days), so a chosen range had to be retyped each time (final whole-branch review) | `ShopLayout` keeps `{shopId, from, to}` (per shop; ignored for another shop); `HistoryScreen` takes `initialRange` (read once at mount; fetches it instead of `(null, null)` and shows it in the inputs) and reports the server-echoed `from`/`to` through `onRangeLoaded` only after a successful load. No router/URL change. Tests: history «HistoryScreen initial range» ×2, «ShopLayout history range» ×2 (round trip keeps the range; another shop starts with `(null, null)`) | fixed — commit `4e4af52` |
| M29 | A version row in the day screen showed only the time, so an owner correction made on a later day looked out of order, and its accessible name ran time and author together («21:42ΜΑΡΙΑ») (final review; closes the L77 part) | `owner_correction` rows use `formatStampEl` («Τρι 10/11 14:32»), staff rows keep the time (staff submit only on their business day); « · » separates time and author. Tests: day «lists the versions newest first» (updated), «an owner correction row … full stamp» | fixed — commit `4e4af52` |
| L79 | `HistoryScreen` read `list.configs[configId]` without the `Object.hasOwn` guard `DayScreen` uses (final review) | Same guard added. Test: a config id `constructor`/`toString` is «Δεν διαβάζεται» | fixed — commit `4e4af52` |
| L80 | Correcting a schema-1 version re-attributes every expense line to `{kind:'owner'}`: schema 2 has no unknown-author value, so `snapshotFromInputs` cannot keep an author a schema-1 line never had. Affects only pre-schema-2 dev rows | Accept (no production data predates schema 2) | open — accepted |
| L66 | 100: T9 catches any `check_violation`, not specifically `closings_kind_shape`; no positive `owner_correction` insert case; T5 has no 366/367-day boundary and no `p_to`-only case | Tighten when 100 is next touched | open |
| L67 | The list's `configs` holds the configs of the current versions only (the day detail carries all of them); parsers and screens must not expect more | By design | open (by design) |
| L68 | 090 was re-run whole on dev after the stage-3 migrations, but the connector never showed whether its realtime block (T8) raised the `SKIPPED` NOTICE or ran | Check `pg_inherits` for `realtime.messages` partitions when re-running | open |
| L69 | The owner can attribute a new expense line to any staff member of the shop (the server accepts it) | Trusted role; the owner may also leave lines as `{kind:'owner'}` | open — accepted |
| L70 | 110 has no test for: an unsubmitted day with a non-null `expected_current_id` (→ `closing_changed`, `current_id` null); `config_mismatch` on the unsubmitted branch; today with an open closing but no submission (→ `no_closing_day`) | Add to 110 | open |
| L71 | The advisory-lock key builds its date with `p_business_date::text`, which follows `DateStyle` | Use `to_char(…, 'YYYY-MM-DD')` | open |
| L72 | 110 has unused variables (`exp_`, `cases`) | Clean up | open |
| L73 | The same-key race and the owner-vs-staff-submit locking in `owner_save_closing` are written but exercised by no test (single-transaction SQL tests cannot interleave) | Needs two real sessions (see Not verified) | verified (stage 7) — `supabase/local/races.mjs`: the same owner save twice, and an owner save that waited for a submit |
| L74 | `parseHistoryList`/`parseDayDetail` are lenient on purpose: missing `configs`/`staff_names` → `{}`, missing `corrects_closing_id` → `null`. Untested: `version_count` < 1 or non-integer, a non-object `configs`, the `closingDay` `ok:false` mapping | Add tests or tighten | open |
| L75 | `model.ts`: `formatStampEl` maps `en-GB` weekday names and falls back to English if the runtime ICU differs; `snapshotFromInputs` does not check `newId()` output against the expense-id charset; `applyLocalEdit` accepts `e:<id>:d`/`:a` without an `e:<id>` line; the inputs → snapshot round trip drops expenses beyond `maxExpenses` and zero values (impossible for validated stored inputs); untested: duplicate-id replacement, a non-canonical denomination skip, `summarizeOpen` with an invalid box | Accept / test when touched | open |
| L76 | `HistoryScreen`: list-row tests only check wiring against `summarizeInputs`, no literal amounts; no test that «Ξανά» repeats a non-default range; date inputs keep what was typed when the server answers a different range; the fetch effect refetches `(null, null)` on `api`/`shopId` change without resetting `from`/`to` (masked by `key={shopId}`) | Test / reset | open |
| L77 | `DayScreen`: `.day-title` has no CSS rule; no test that a reload drops an in-flight earlier response | Polish | open |
| L78 | `CorrectionEditor`: the key-on-version-id comment is misleading (the loading state is what remounts it); `editing` stays true when a reload returns an unreadable current or an error, so a later «Ξανά» reopens the editor silently; one stale render of the old day's editor on a date change; the editor shows no author on expense rows and no Φάκελος; untested: closing the conflict sheet then saving again, the `config_mismatch` «Φόρτωση νέας» refetch, an unsubmitted-day save leaving the editor. The brief's invalid-box test value `'5-3'` is sanitized to `53` by the box, so the test uses `'1.234'` (same requirement: an invalid box blocks save) | Polish / add tests | open |

Known open items (by design or deferred, not review findings):
- An unfinished correction is lost on leaving the screen (the editor's state is local; «Άκυρο», a tab switch or a reload drops it, with no confirmation).
- Correcting a schema-1 version re-attributes every expense line to `{kind:'owner'}` (L80).
- There is no void UI: `closings.voided_at` exists and every read ignores voided rows, but nothing sets it from the app.
- The owner can attribute a line to any staff member of the shop (L69).
- No device label in history: `closings.device_user_id` has no FK to `devices` (open since Plan 3), and owner rows have none.
- On dev, the `seq` back-fill followed `created_at, id` order; from then on `seq` (insertion order) is the only ordering of versions.

## Stage 4 findings (store link entry)
Whole-branch review after Tasks 1–6 (one fix pass, commit `39c5652`). Continues the severity scheme above.

| ID | Issue | Fix | Status |
|---|---|---|---|
| M30 | The 30-day prune in `join_shop` would have deleted every phone paired before stage 4 that is in use today: `last_seen_at` is new, so those rows fell back to their pairing date (often > 30 days) | The migration back-fills `last_seen_at`/`last_staff_id` from the phone's latest staff session / submitted closing in its current shop before anything can prune (fixed inside `20261112000001`, which was not yet applied); 120 T10 keeps an old-but-recently-used phone. On dev all 3 devices got a date | fixed |
| M31 | 060 T7 updated `devices.revoked_at` as `authenticated`, which the migration revokes | Done as the migration owner | fixed |
| M32 | 120 T11's anon checks were vacuous, and several 120 comparisons passed on null | `has_*_privilege` asserts; `is distinct from`/`coalesce` | fixed |
| M33 | No test that the old staff token fails to write after «Νέος σύνδεσμος» | 120 T9: `set_closing_field` with the old token before and after a re-join | fixed |
| M34 | The store code overflowed a phone-width owner screen (sideways scroll) | `.pair-code` `clamp(18px, 6vw, 30px)` + `overflow-wrap: anywhere` (CSS only; jsdom cannot test layout) | fixed — check on a real phone |
| M35 | A phone that lost its store (`not_a_device` mid-use) and could not return silently landed on the entry screen with no explanation | Gate: `loading` carries the notice, the entry screen shows it | fixed |
| M36 | A malformed join link opened on a phone already in a store was dropped silently | «Ο σύνδεσμος δεν είναι σωστός.» | fixed |
| M37 | Anyone with the link (no PIN) can read the shop name, settings and staff names and trigger PIN lockouts | Accepted by design: the link is the store's door. Remedy: «Νέος σύνδεσμος» | open — accepted |
| L81 | Anonymous `auth.users` rows of removed / pruned / rotated-out devices are never deleted | `private.purge_stale()` (daily `pg_cron` job `purge_stale`, 03:30 UTC) deletes anonymous users older than 30 days with no `devices` row and no auth session used in 30 days; shop/account deletion keeps the shop's phone users for that purge (migration `20261115000001_erasure`, branch `legal-fixes`) | fixed — applied to dev 2026-11-16, `160` passes |
| L82 | A removed phone already joined to the realtime channel keeps receiving broadcasts until it rejoins or its token refreshes (the existing realtime known limit; writes stop at once) | Known limit | open |
| L83 | Offline join of *another* store's link on a phone already in a store loses that key (the hash is already cleared); the cashier opens the link again | Deferred minor | open |
| L84 | A reload loop is possible only if the server is inconsistent (a phone function keeps raising 42501 while `device_context` succeeds) | Deferred minor | open |
| L85 | At startup with a stale stored key and a new link, the «Ζήτα τον νέο σύνδεσμο» notice shows briefly while the new link is tried | Deferred minor | open |
| L86 | A phoneApp test labelled «Review Focus 4» tests a revoked phone, not missing storage | Relabel / add the storage case | open |

Accepted by design (spec): «Αφαίρεση» is undone by the phone's silent re-join while it still holds the key (the
confirmation says so; «Νέος σύνδεσμος» is the way to keep a phone out); `owner_rotate_join_key` does not retry a key
collision (80 bits); a `%23`-encoded pasted link is refused, not misread.

## Review findings (2026-11-11 whole-project scan)
Branch `fix/review-2026-11-11`. Continues the severity scheme above.

| ID | Issue | Fix | Status |
|---|---|---|---|
| M38 | No Supabase request had a timeout: a stalled connection (weak Wi-Fi, not fully offline) hung for minutes, `loadGate` sat on «Φόρτωση…» with no retry, and the sync engine (one load and one write in flight) sent nothing and kept Υποβολή disabled | `src/data/remote/timeoutFetch.ts`, set once in `client.ts`: 15 s per attempt (RPC calls, POST, fail as `network` after 15 s; GET table reads are retried by postgrest-js up to 3× with 1/2/4 s waits, so ≈ 67 s, see L92), rejects with `request_timeout`, mapped to `network` by both `NETWORK_RE`; a caller's own abort passes through unchanged | fixed — `bc5c5a9` |
| L87 | Owner «Σήμερα» showed no date and had no stale-day guard: on a slow/offline start it showed another day's cached snapshot under «Σήμερα», and edits typed there were dropped as `wrong_day` | `TodayScreen` shows the date (`formatDayEl`) and renders a snapshot only when its `businessDate` equals `loadedDate` (last successful load in this mount; `staleDay` guard) | fixed — `cc8d0eb` |
| L88 | `formatClock`/`formatDate` used the browser's time zone; every other timestamp uses Europe/Athens | `formatClock` via `formatTimeEl`, `formatDate` via an Athens `Intl.DateTimeFormat`; unparseable input is returned unchanged | fixed — `1786594` |
| L89 | `TodayScreen` kept `expectedOverride` (set after `closing_changed`) until a save succeeded: if a cashier submitted in between, the next «Καταχώρηση αλλαγών» was guarded on the outdated id and failed once | `expectedOverride` is `{forSubmit, id}` and is used only while `forSubmit === lastSubmit.closingId` | fixed — `12a7256` |
| L90 | A response whose body stalls after the headers is not covered by the request timeout (the timer is cleared when the fetch settles); a caller's own abort arriving while the body is read is not forwarded either (the caller-signal listener is removed once headers arrive); no caller passes a signal today | Deferred minor | open |
| L92 | GET table reads (owner settings/staff/devices reads) time out after ≈ 67 s, not 15 s, because postgrest-js retries a timed-out GET 3× (1/2/4 s waits) | Options: `db: { retry: false }` (also drops 503/520 retries) or accept | open |
| L91 | An owner opening «Σήμερα» offline sees no cached numbers (accepted trade-off of L87) | Accepted | open — accepted |

## Security review 2026-11-14
Branch `fix/security-2026-11-14` (from `c940354`). Findings: `SECURITY_FINDINGS_2026-11-14.md`; plan: `docs/superpowers/plans/2026-11-14-security-fixes.md`. Continues the severity scheme above. Migrations `20261114000001`…`…0007` are applied to dev (`fstfuhogvsdaiwpfdmep`, 2026-11-14).

| ID | Issue | Fix | Status |
|---|---|---|---|
| H23 | `expense_suggestion_data()` returned 180 days of expense history to any device with the store link, no PIN | takes the staff token (`expense_suggestion_data(p_token text)`), checks the live staff session; client passes it | fixed — `7faf149` |
| H24 | 4-digit PIN guessable in days | per-trusted-phone escalating lockout (`3dc0caa`), then **6-digit PINs with a hard cutover** (`5f73b07`, `c4942d4`; user decision after the plan: all dev PINs cleared, every live staff session revoked, owner sees «Χωρίς PIN — όρισε νέο»). Residual: with 6 digits an outsider gets ~35–40 guesses in the first ~32 h, then 5/day per cashier — a negligible chance, but attacks are silent to the owner (owner-visible alert, e.g. `lock_level` ≥ 2, is a follow-up) | fixed — `3dc0caa`, `5f73b07`, `c4942d4`; residual open |
| M39 | One hostile phone could lock a cashier out for everyone | the lock is per device (`device_staff_trust`); a phone that already signed that cashier in keeps working while the cashier is locked elsewhere; the lock end time is shown (`a61aea8`: «αύριο στις HH:MM» when it ends on another Athens day) | fixed — `3dc0caa`, `a61aea8` |
| M40 | A cashier could attribute an expense to a colleague / a line not in the live closing | `submit_closing` accepts only expense lines of the live closing, with the stored author | fixed — `1a719d9` |
| M41 | No limit on shops, staff or config versions | caps 20 shops/owner, 100 staff/shop, 50 versions/shop (`bfb1962`); server clamp of `maxExpenses` (`check_config` rejects ∉ 0..30, `private.max_expenses`) so the M42 cap is meaningful (`4357798`) | fixed — `bfb1962`, `4357798`; volume residual open |
| M42 | No limit on fields in a live closing | `write_closing_field` limits field keys to the pinned config (denominations, channels) and caps `e:` rows at 5 × `maxExpenses` (≤ 150); never raises on a junk config | fixed — `4f05911`, `4357798` |
| L93 | `verify_staff_pin` leftover callable | dropped (the PIN check is `private.check_staff_pin` only) | fixed — `3dc0caa` |
| L94 | Leaked-password protection off | Supabase dashboard → Authentication → enable leaked-password protection | **open — user action** |
| L95 | No CSP / security headers at the host | `vercel.json` headers + CSP | fixed in code — `dce826e`; not verified on a real deployment |

Test-only fix `3f614be`: two pre-existing SQL test bugs (`100` T9 assumed every `closings` row is a staff row; `110` T15 called `private.current_closing` as `authenticated`). Final-review fixes: `4357798` (I1 server clamp), `a61aea8` (I2, I3 lock time and owner hint on a locked phone), `5fcc5a9` (docs), `c4942d4` (migration 6 re-creates the PIN checks before the cutover update).

**Deploy order:** the new client must be deployed together with the DB. The old build cannot load suggestions (H23) and has a 4-digit PIN pad (H24). After deploy every owner must set a new 6-digit PIN for every cashier («Χωρίς PIN — όρισε νέο»); until then nobody can sign in.

**SQL run:** per-task runs (T1: 130/040/070 PASS, 100/110 failed on the pre-existing test bugs, PASS after `3f614be`; T2: 040/070/090/100/110/130; T3: 140/030/060/120/050), then `010`–`140` all 14 PASS on dev (~00:23 UTC, after migrations 1–5), then `010`–`150` all 15 PASS (2026-11-14 17:20:05 UTC, after migrations 1–7; `realtime.messages` has 7 partitions, so the realtime blocks ran, not SKIPPED). New/extended files: `130` (suggestions), `140` (lockout), `150` (6-digit PINs), plus `020`, `040`, `050`, `060`, `070`, `080`, `090`, `100`, `110`, `120`.
**Advisors after 1–7:** only the known «authenticated can execute SECURITY DEFINER» (24; `verify_staff_pin` gone; `expense_suggestion_data(p_token text)`), «RLS enabled no policy» (5, now incl. `device_staff_trust`), the anonymous-policy warnings, and leaked-password protection (L94).
**App:** `npm test -- --exclude '.claude/**'` 62 files / 841 tests pass, `npm run typecheck` clean, `npm run build` ok.

**Open / residual**
| ID | What | Status |
|---|---|---|
| L94 | leaked-password protection (dashboard) | open — user action |
| L96 | H24 residual: attacks stay silent to the owner (follow-up: owner-visible alert at `lock_level` ≥ 2) | open |
| L97 | Device locks are invisible in the owner UI (only the «Αφαίρεση» way out, hinted on the phone); «Προσωπικό» «Κλειδωμένος έως» now blocks untrusted phones only | open |
| L98 | A locked trusted phone can shed its lock by clearing site data / switching shop (lands on the cashier track) | open — accepted |
| L99 | `pin_not_set` is reported before `staff_locked`, so a link holder learns which cashiers have no PIN | open — low value |
| L100 | M41 volume: 20 shops × 50 versions × 64 KB/day per account; `owner_save_closing` and cashier resubmits are uncapped | open |
| L101 | `submit_closing` accepts the same expense id twice in one `inputs`; amounts in a submit are still not proven equal to the live fields (accepted trust) | open |
| L102 | Deferred minors: `check_config` accepts a missing `maxExpenses` key (read as 0) but rejects JSON `5.0`/`30.0` that TS accepts; `SignInScreen` imports `PIN_LENGTH` from `owner/model`; `020` T12 checks `sqlerrm` only; a duplicate staff name at exactly 100 staff reports `too_many_staff`; `130` lacks deactivated-staff/stale-date token cases; `T-M40-5` does not assert the repeat's `closing_id`; `070` T7 and `090` lost some cross-cashier / expense-line coverage; historical specs still say 4 digits | open |

## Legal review 2026-11-14
Branch `legal-fixes`. Findings: `LEGAL_FINDINGS_2026-11-14.md`; plan: `docs/superpowers/plans/2026-11-14-legal-fixes.md`
(Part A = paperwork for Dimitris, Part B = code). Not legal advice; a Greek lawyer reviews the texts (A5).

| ID | Issue | Why it matters | Status |
|---|---|---|---|
| LG1 | No privacy notice, terms or provider identity | GDPR Art. 13 notice at collection; a B2B seller must say who it is | open — Task 5 (legal pages) waits for the provider details and the LG4 answer |
| LG2 | Nothing can be deleted | GDPR Art. 17 / 5(1)(e): erasure and limited retention | fixed in code — migration `20261115000001_erasure` + owner buttons; applied to dev 2026-11-16, `160` passes; manual owner check pending |
| LG3 | No data processing agreements | We process each shop's staff data (Art. 28); Supabase and Vercel are sub-processors | open — DPA text in Task 5; sub-processor DPAs are A2 |
| LG4 | Ownership of tameioV2 undocumented | An employer may own a program written for it (Law 2121/1993 Art. 40) | open — A1 (written confirmation) |
| LG5 | Employee monitoring | Per-cashier authorship and lockouts; the shop must inform its staff | open — terms/DPA text and the «Προσωπικό» notice in Task 5 |
| LG6 | No liability cap, no "not a fiscal record" | Totals and corrections could be mistaken for tax records | open — terms in Task 5 |
| LG7 | No breach procedure | 72 h to the authority; processors must tell controllers without delay | fixed — `docs/legal/breach-procedure.md`, `docs/legal/processing-record.md` |
| LG8 | A real shop's details in the repo | Another business's data and formulas would be shared with the code | fixed — `b6b360b`; git history still has the name |
| LG9 | No third-party notices | MIT/OFL require keeping the copyright notice | fixed — `00d8f6f` (`npm run notices`) |
| LG10 | Brand and product names | Trademark conflict for the commercial name | open — A3 (register check) |
| LG11 | Selling needs a registered business | Invoicing and VAT before the first charge | open — A4 |

Final-review fixes: a deleted shop's phone users are no longer deleted at once (the phone's stored token would make its
next join fail with «Κάτι πήγε στραβά» for up to an hour; the purge removes them later); `owner_erase_staff` locks the
shop `for no key update` (no deadlock with a concurrent sign-in). Deferred minors: a deleted shop's cached snapshot and
queue stay in its phones' localStorage (only the owner's browser runs `clearShop`); the phone of a deleted shop sees
«Ζήτα τον νέο σύνδεσμο»; `owner_delete_shop` can deadlock with a concurrent phone write (one side is aborted, nothing
half-done); a retry after a timed-out but committed shop delete answers `not_owner`; `160` T11 inserts only four
columns into `auth.sessions` (check the table on dev).

## Stage 5 findings (multiple closings per day)
Branch `stage-5-multi-closing` (plan `docs/superpowers/plans/2026-11-17-stage-5-multiple-closings-per-day.md`, spec
`docs/superpowers/specs/2026-11-17-multiple-closings-per-day-design.md`). Task-by-task reviews, then one final
whole-branch review and one fix wave (`2f25fcd`, `bce5782`, `affc2d6`). Continues the severity scheme above. Every SQL item
below is applied to dev (2026-11-17) and its SQL tests pass; the two-session concurrency check (M45) has not run.

| ID | Issue | Fix | Status |
|---|---|---|---|
| M43 | The submit sheet could send closing 1's numbers as closing 2: it froze inputs and revision when it opened, but `submit()` took the closing number, config and date from the register's current snapshot, so a `closing_started` resync under an open sheet sent closing 1's inputs with `p_closing_no` = 2 (final review F1) | `SubmitSheet` also freezes `configId` and calls `onSubmit(inputs, revision, target)` with `{configId, businessDate, closingNo}`; `RegisterScreen.submit` sends exactly that (the server then answers `wrong_closing`/`wrong_day`/`config_mismatch`). Test: liveRegister «F1: closing 2 starts and is resynced under an open sheet…» | fixed in code — `2f25fcd` |
| M44 | «Σήμερα» reused its idempotency key across closings: a failed save on closing 2 followed by closing 3 with identical inputs re-sent the old key (the server answers `idempotency_conflict`, since a repeat must match `closing_no`); the remembered `expectedOverride` could also apply to another closing (final review F3) | `saveKey` and `expectedOverride` carry `closingNo`; another closing mints a new key and ignores the override. Tests: today «F3: …» ×2 | fixed in code — `affc2d6` |
| M45 | Concurrency of `start_next_closing` against writes, submits and a second start is argued from the locks (the live row `for update` in all of them), never exercised: SQL test files are one transaction each (final review F2) | Two-session check after applying (see Not verified) | verified (stage 7) — `supabase/local/races.mjs` runs start/start, write/start, submit/start, submit/save and more with real sessions on Postgres 17 |
| L103 | Review minors fixed in the wave: `submit_closing` repeat also matches `closing_no` (+170 case); CHECKs on `open_closings.closings_planned`/`cash_mode`; `set_closing_plan` locks the shop `for no key update`; start-next `not_submitted`/`no_more_closings` also resync; one TS source for the 1..6 limit (`MAX_CLOSINGS`, router via `isClosingNo`); 170 T2 loop message; 180 T6 positive per-closing case; a comment on today + no open closing in `owner_save_closing`; a `running` history screen test; `summarizeDay` once per card; `DayScreen` `editing: number \| null` (no other closing's editor, re-clicking the shown pill keeps edits) | `bce5782`, `2f25fcd`, `affc2d6` | fixed in code; SQL parts applied to dev and 170/180 pass (2026-11-17) |
| L104 | The "is this the live closing" check (`closing_no` differs, or a higher row exists) is written three times (`write_closing_field`, `submit_closing`, `start_next_closing`), and the idempotency-repeat predicate twice in `submit_closing` and three times in `owner_save_closing` | A private helper each | open |
| L105 | No SQL test for `live_closing_no` null when today has no open closing yet | Add to 180 | fixed (stage 7) — 180 T0 |
| L106 | `gate.ts` lists `wrong_closing`/`not_submitted`/`no_more_closings` as explicit no-op cases that duplicate `default` | Fold into `default` (or keep as documentation) | open |
| L107 | Other authors' hidden queued edits of an earlier closing stay in localStorage until the day changes (never sent; `savePending` prunes only by day) | Also prune by closing | open |
| L108 | `liveRegister.test.tsx` `confirmStart(no)` has an unused parameter; no test that a gate-class error from `startNextClosing` (`session_invalid`, `wrong_day`, …) reaches `onServerError` | Add the test, drop the parameter | open |
| L109 | `data/remote/owner.ts` imports runtime values from `features/` (`MAX_CLOSINGS_PER_DAY`, `isCashMode`) | Move the guards to a shared module | open |
| L110 | `ClosingPlanCard`: a save that finishes after a newer edit still shows «Αποθηκεύτηκε…» for the older plan | Compare the saved plan with the current one | fixed (stage 7) |
| L111 | Day detail: a closing with no readable version and an unreadable `open` is dropped from the selector silently (`parseDayClosing` → null) | Show it as «Δεν διαβάζεται» | open |
| L112 | In `running` mode an owner correction of closing 1's expenses does not reach the lines already copied into closing 2 (declined by the final review: each closing is its own record) | By design for now | open — accepted |
| L113 | Accepted server asymmetries: the day detail reports `closings_planned = greatest(1, count)` for a day without a closing-1 open closing (the list reports the count); `owner_save_closing` accepts a first filing of a non-live closing of today that has fields and no version, but no read path offers it | Documented in CLAUDE.md | open — accepted |

## Stage 6 findings (shop roles)
| ID | Issue | Fix | Status |
|---|---|---|---|
| L114 | Performance advisor (2026-11-17, after applying stage 6): `shop_members_user_id_fkey` has no covering index. The only index with `user_id` is the partial unique `(shop_id, user_id)`, so `my_shops`, `private.shop_role` lookups by user and the `on delete set null` on auth-user deletion scan by `user_id`. Harmless at ≤ 20 live rows per shop | A plain index on `shop_members (user_id)` in a later migration | fixed (stage 7, `…audit_fixes`) |

## Stage 7 findings (audit rounds 2026-12-24)
All fixed on `stage-7-hardening` unless the status says otherwise.

| ID | Issue | Fix | Status |
|---|---|---|---|
| H26 | A float typed as `2.000` published 2,00 € (the draft kept the last valid prefix) | Invalid text restores the last settled amount and blocks publishing; the hint says «χωρίς τελεία στις χιλιάδες» | fixed |
| H27 | An edit still queued when the connection dropped was replayed as last-write-wins and overwrote a colleague's newer value | `withBases`: leaving live gives every unsent edit a base version | fixed |
| M46 | A second day-change edit between the old and the new time moved the business date back to yesterday: every cashier signed out, yesterday's closing live again | A floor on both sides of the switch in `private.business_date` | fixed |
| M47 | After `wrong_closing` the open submit sheet followed onto the next closing; a second tap submitted it empty | The sheet closes with a toast; it never follows onto another closing | fixed |
| M48 | Offline start with an expired token waited ~25 s, then stayed offline; a failed refresh could read as «not in a store» | Cached register after 4 s, background re-checks, no RPC without a token | fixed |
| M49 | A submit that failed after its sheet was closed showed nothing | Toast | fixed |
| M50 | An unsaved correction was lost by any tab, back or page close | `useLeaveGuard` | fixed |
| M51 | Printing any owner page gave blank paper | Print rules hide the rest only while something `.print-only` or a sheet is open | fixed |
| M52 | Settings edited while a publish was in flight were silently discarded | Sections disabled meanwhile | fixed |
| M53 | A removed or demoted manager still knows the store link and the PINs they set, and could enter as a phone; the screen said access was lost | The sheet says so and points to «Νέος σύνδεσμος» and new PINs; `set_staff_pin` now also ends the cashier's sessions | fixed (by design not automatic) |
| M54 | Expense suggestions: PostgREST returns 1000 rows at most and the oldest came first, so a busy shop stopped learning | The newest 1000 lines | fixed |
| M55 | Joining while the owner replaced the store key could leave the phone in; `owner_rotate_join_key` and a sign-in could deadlock | One lock order, key row held until commit; both reproduced and then fixed in `races.mjs` | fixed |
| M56 | (second scan) After a deploy, weak Wi-Fi could give the new page without its files: a blank screen although a complete build was stored | The service worker always opens its own stored build; the update comes through the notice | fixed |
| L121 | (second scan) A coin calculator left open while the next closing started wrote the old coins into it | It closes with its closing | fixed |
| L122 | (second scan) A load answered before a resubmit brought the older «Υποβλήθηκε» back | `laterSubmit` | fixed |
| M57 | (second scan) A deleted channel's id went to the next new channel, and the month report added the two together (example: 500,00 of WOLT shown as ΔΩΡΟΚΑΡΤΕΣ) | New channels and totals get ids that never repeat (`freshId`). A shop that already reused an id keeps those months merged | fixed |
| M58 | (second scan) «Αποσύνδεση» of the owner without a connection and with an expired token was undone when the connection came back: auth-js keeps the session it cannot refresh | `signOut` removes the stored session itself | fixed |
| L123 | (second scan) The owner area opened offline with an expired token showed the login | «Δεν υπάρχει σύνδεση» with a retry | fixed |
| L124 | (second scan) A waiting invite was not opened after signing in from a shop address | It resumes from there too | fixed |
| L125 | (second scan) The owner login had no way back to the register (installed app: no browser buttons) | «← Ταμείο» | fixed |
| H28 | (browser audit) On a phone the «Συσκευές» tab, the «−» of the formula builder and the channel names in «Ρυθμίσεις» were cut off or unreadable; the shops in the invite form were broken over lines | Phone layout for the tabs, the formula rows and the name rows; checked at 360 and 320 px | fixed |
| M59 | (browser audit) Login, signup, reset, PIN and delete-account boxes had no visible label | Visible labels | fixed |
| M60 | (browser audit) Tab left every open sheet, and the page behind it scrolled | The page is `inert` and does not scroll while a sheet is open (`ui/Sheet.tsx`) | fixed |
| M61 | (browser audit) Text over the background glows was below 4.5:1 in both themes | New color tokens (`theme.css`) | fixed |
| M62 | (browser audit) A large amount ran under «Φάκελος»; a colleague's name tag squeezed the expense description away; history rows ran into their amounts | Wrapping bar, tag on the box's edge, gaps | fixed |
| L126 | (browser audit) Smaller ones: role badge, link spacing, selected version, open/close arrow, toast width, menu roles, missing name of an expense without description | | fixed |
| L127 | Known vulnerabilities in development packages (vitest, parse5, source-map-js; none in what ships) | `npm audit fix` | fixed |
| M63 | (last scan) The crash screen's «Ανανέωση» reopened the same stored build even when a fixed one was waiting | It switches to the waiting build (`updates.apply`) | fixed |
| M64 | (last scan) Numbers typed while a correction was being saved were lost silently | The boxes are disabled during the save | fixed |
| L128 | (last scan) «Δεν υπάρχει σύνδεση» of the owner area stayed for up to a minute after the connection was back | It asks again every 10 s and says so (auth-js repeats a failed answer for 60 s) | fixed |
| L129 | (last scan) Owner sign-out offline with an expired token kept the session ~25 s: closing the app meanwhile undid it | The stored session is removed after 3 s | fixed |
| L130 | (last scan) A deploy that changes only the headers (`vercel.json`) never reached installed phones | The headers are part of the build version | fixed |
| L131 | (last scan) A cashier's name stayed on a box of the next closing | The box says goodbye when it disappears | fixed |
| L132 | (last scan) The offline text spoke of a signed-in account on a cashier's phone | Text changed | fixed |
| L115 | A server 502/503/504/429 stopped the live register until «Δοκίμασε ξανά» | Mapped to `network` (retried) | fixed |
| L116 | `order` of an expense line was any JSON number (100 000 digits in every snapshot) | At most 32 characters | fixed |
| L117 | The email of a removed member or a withdrawn invite was kept for good | Cleared on removal | fixed |
| L118 | Invite and email-link texts: no reason for the login form, one text for every link failure, English `same_password`, no retry buttons, errors that stayed on screen | New texts and retries | fixed |
| L119 | Accountant: «Σε εξέλιξη» card led nowhere; «διορθωμένο» missing on multi-closing days; «Έξοδα» shown twice | See `HistoryScreen`, `expensesTotalId` | fixed |
| L120 | Shops made before stage 7 are limited to 10 expense lines, with no control to change it | 30 for new shops and on the next publish | fixed — an existing shop needs one publish |

## Field report 2026-11-16 (live closing offline while typing)

| ID | Issue | Fix | Status |
|---|---|---|---|
| H25 | Entering a closing showed «Εκτός σύνδεσης» and the boxes stopped syncing. Every box focus and blur sent a presence `track()` (tabbing = 2 per box), so quick entry hit Supabase's per-client presence limit; the server closed the channel (`ClientPresenceRateLimitReached` in the dev realtime logs, 2026-11-15 23:48 UTC). realtime-js never rejoins a server-closed channel, so `openShopChannel` stayed `offline` for good, and the engine sends writes only while live: every edit after that sat in the queue | `live.ts`: presence throttled to one track per `PRESENCE_MIN_INTERVAL_MS` (1 s), latest focus sent at the end of the window, an unchanged focus not sent; a channel closed by the server is replaced by a fresh one after `REOPEN_AFTER_CLOSE_MS` (10 s), and the dead channel's late callbacks are ignored. Tests in liveRemote «presence throttle and server close» | fixed — not verified on a real device |

## Tests
Vitest, `tests/` — all import real `src/core` functions:
money (incl. `centsToPlain` negatives), denominations, config (validation, cycles, defaults, JSON-shaped
unknown input, `isShopConfig`), formula (evaluation, stale inputs, invalid config, `validateClosingInputs`,
`ClosingInputsInvalidError`), presets (V2 parity, deep-freeze), envelope (greedy trap, shortfall, non-5c
targets, 20 000€ timing, NaN/negative/fractional counts, bounded search above MAX_UNITS), suggestions
(ranking, learning from submissions: grouping, recency, 30-amount cap, malformed entries, new shop empty),
tare, core purity (side-effect imports, `require()`, directory escape).
UI (jsdom + Testing Library): primitives, counting cards, expenses + learned suggestions, Φάκελος, Υποβολή/share, staff/date/menu/theme, Αποβάρα, coin calculator, end-to-end register flows (V2 parity, mode switch, blocking, thousands separator, submit + learning, storage failure, no-storage notice, navigation, live closing across two phones, another day's cached closing hidden, per-cashier queue, sign-out drain), owner area wiring (menu entry, lazy load, email-link redirect to #/owner).
Owner model — pure, no supabase-js loaded (`tests/app/ownerRouter.test.ts`, `tests/data/ownerApi.test.ts`, `tests/data/ownerLocal.test.ts`, `tests/data/remoteErrors.test.ts`, `tests/features/owner/{model,messages,preview,settingsDraft}.test.ts`): settings reducer, terms, preview, limits, messages, `mapError`, owner API parameter names, owner drafts, auth storage.
Owner UI (`tests/features/owner/*.test.tsx`, jsdom + Testing Library against `fakeApi.ts`, never loads supabase-js): auth + link errors, shops, new shop, settings publish/conflict/draft, formula builder + preview, staff, devices.
Database: supabase/tests 010–090 (RLS, owner functions, pairing/PIN lockout, submit/idempotency/suggestions, owner app, staff sessions + business date + day change, session submit + schema 2, open closing (per-field LWW/stale, strict shapes, expense authors + cap, owner variants, realtime topic authorization incl. revoked phone/deactivated cashier, no direct table access), live submit (revision check, pinned config, `last_submit`, owner-authored lines)) — all nine run whole against the dev project on 2026-11-10 after the stage-2 migrations, all passing; 080 and 090 re-run whole (as committed) on 2026-11-11 after `20261108000003_live_fixes` (ack carries the stored value, owner `wrong_day`), both passing with partitions present (5) (each ends in ROLLBACK). On that run `realtime.messages` had daily partitions, so the 080 T2/I2 and 090 T8 broadcast/policy blocks executed instead of skipping (they raise a NOTICE and skip when no partition exists). `list_migrations` shows all five stage-2 migrations applied on dev, plus `live_fixes` (2026-11-11).
Stage 3 database: `100_history.sql` (version log `seq`, `owner_list_closings`, `owner_get_closing_day`, suggestions on the current version, a voided current version falling back to the previous one, `not_owner` for a foreign owner/unknown shop/phone, backdated `created_at` proving `seq` decides) and `110_owner_save_closing.sql` (`owner_save_closing`: new version rows with the original untouched, `open_closings` untouched, same-key repeat/conflict, `closing_changed` after a stale expectation or a staff resubmission (sequential), `not_owner`, `bad_inputs`, authorship of deactivated/never-signed-in staff, `config_mismatch`, filing an unsubmitted day). What was actually run on dev (`fstfuhogvsdaiwpfdmep`) during stage 3: Task 1 — 100 whole, then 040, 070 and 090 whole (all pass unchanged); Task 2 — 110 whole, then 100 and 090; after the relock fix (`owner_save_closing_relock`) — 110 and 100 whole; security advisors after each migration: only the usual «authenticated can execute SECURITY DEFINER» warning for the new public functions, no new finding category. The full 010–110 run was **not** repeated at the end (see Not verified).
Stage 3 app (pure, no supabase-js): `tests/data/history.test.ts` (shape-checked parsers), `tests/data/ownerApi.test.ts` + `remoteErrors.test.ts` + `tests/features/owner/messages.test.ts` (RPC parameter names, `saveClosing` mapping, the six error strings), `tests/app/ownerRouter.test.ts` + `dates.test.ts` (history routes, `formatStampEl`), `tests/features/owner/history/model.test.ts` (summaries, breakdown, inputs → local snapshot, `applyLocalEdit`). UI against `fakeApi.ts`: `history.test.tsx` (range list, range kept across list → day → list, «Δεν υποβλήθηκε», «διορθωμένο», errors/retry), `day.test.tsx` (versions, older version, breakdown, Φάκελος, unreadable versions, unsubmitted day, superseded response), `correction.test.tsx` (prefill, edit + save with ids/authors kept, owner-authored lines, blocked states, one call per double click, retry key reuse, `closing_changed` conflict sheet with both choices, `config_mismatch`, filing an unsubmitted day).
Live closing (pure, no supabase-js): `tests/features/register/live/*` (field model + key regex, merge, sync engine: queue/replay/stale/wrong_day/halt/restart), `tests/data/liveRemote.test.ts` (shape-checked parsers, channel wrapper against a stub), `tests/data/openClosing.test.ts` (local storage), register + owner «Σήμερα» flows against fakes.
Phone: gate reducer, phone local storage, DeviceApi mapping, sign-in/pair screens, register submit flow, owner day-change screen (`tests/features/phone/*`, `tests/data/*`, `tests/features/owner/*`) — `npm test` 601/601 on 53 files, `npm run typecheck` clean, `npm run build` ok (2026-11-11, after the final-review fixes on `stage-2-live-closing`; one of ~15 full runs hit a 1 s `waitFor` timeout in phoneApp «an offline phone re-checks…» under parallel load, unrelated to this wave — passes on re-run). A run overlapping a sleeping machine once showed 21 timeout failures; re-run, 580/580 in 3.3 s of test time.

Stage 3 verification (2026-11-11, `stage-3-history` at `45c7de4`): `npm test` 677/677 on 58 files (3.85 s), `npm run typecheck` clean, `npm run build` ok (OwnerEntry chunk 76.45 kB, 20.10 kB gzip).

Stage 3 final-review fixes (2026-11-11, `stage-3-history` after `4e4af52`): `npm test` 683/683 on 58 files (4.06 s; +6: history range ×4, owner stamp ×1, `Object.hasOwn` ×1), `npm run typecheck` clean, `npm run build` ok (OwnerEntry chunk 76.97 kB, 20.31 kB gzip).

Stage 4 (store link entry, `stage-4-store-link-entry` at `39c5652`): `npm test` 805/805 on 61 files (run with `--exclude '.claude/**'`: vitest otherwise also collects the agent worktrees), `npm run typecheck` clean, `npm run build` ok (OwnerEntry chunk 109 kB with qrcode-generator, PhoneEntry 4.6 kB). New: `tests/app/joinKey.test.ts` (link, dashes, lower case, Greek look-alikes, wrong length, excluded letters, trailing junk, the join route), phone load path (`loadGate`: one silent re-join, `invalid_code` forgets the key, nothing with an owner session, network keeps the key), `joinStore`, `JoinScreen`, the switch sheet, gate not-in-store notice, owner `StoreLinkCard`/`DevicesScreen` (copy, replace with confirmation, remove, print) against `fakeApi`. SQL: `120_join_keys.sql` (key format/stability, `not_owner` from every owner function, owner cannot join, wrong key, lower case + dashes, join twice = one row, `other_shop` + switch, `staff_sign_in` stamping, `owner_remove_device`, the prune incl. the back-filled case, rotation incl. the old token failing to write, grants for anon/authenticated); 010/020/030/050/060 rewritten for the store key. Dev run: 010–120 all pass on dev (2026-11-11, after both migrations; 010 via the connector, 020–120 in the dashboard SQL editor, run by the user).

Review fixes (2026-11-11, `fix/review-2026-11-11`): `npm test` 821/821 on 62 files, `npm run typecheck` clean, `npm run build` ok. New test file `tests/data/timeoutFetch.test.ts` (timeout, caller abort passes through, no timer left after an in-time response) plus cases for both error mappers, `TodayScreen` (date, stale day, `expectedOverride`) and the Athens time formatters.

Stage 5 (multiple closings per day, `stage-5-multi-closing` after the fix wave `affc2d6`, 2026-11-17): `npm test -- --exclude '.claude/**'` 954/954 on 66 files, `npm run typecheck` clean (`npm run build` ok in the fix wave). New: `tests/app/closingLabel.test.ts`, `tests/features/owner/closingPlan.test.tsx`; extended: router (closing segment), deviceApi/ownerApi parameter names (`p_closing_no`, `start_next_closing`, `set_closing_plan`), both error mappers, live parsers (`closing_no`, `closing_started`), stored snapshot/queue back-compat, sync engine (`wrong_closing`, other-closing loads/broadcasts), register (start-next flow, frozen submit target, share card label), «Σήμερα» (per-closing key), history parsers/model (`combineDay`, `summarizeDay`), week/day/correction screens per closing. SQL: `170_multi_closing.sql` and `180_multi_closing_history.sql` written; `090`/`100`/`110`/`160` adjusted to the new signatures and payloads. Both migrations were applied to dev on 2026-11-17 and 170, 180, 080, 090, 100, 110, 130, 160 pass there (no fixes needed; advisors: only the two new RPCs `set_closing_plan` and `start_next_closing` under the existing accepted «authenticated SECURITY DEFINER executable» warning). 010–070, 120, 140, 150 were not re-run.

CI (GitHub Actions: `npm ci` → typecheck → test on Node 22) ran green on GitHub for `b281da3` —
https://github.com/DGc0des/Tameio4All/actions/runs/36388814893
CI now runs the production build (`npm run build`) as well, after test.

## Not verified
- Stage 7 (hardening), NOT verified:
  - On a real phone: installing from the browser menu (Android) / «Add to Home Screen» (iOS), starting in airplane mode, the
    update notice after a new deploy, the offline banner going away by itself, the cashier-change warning.
  - The service worker behind the real Vercel headers (tested in Chromium with the same CSP served locally).
  - The CSV files opened in the owner's own Excel / Numbers (UTF-8 with BOM, `;` separators are written for Greek settings).
  - Printing from Safari and Firefox (checked in Chromium only).
  - Applied to dev but run there only in part: 210 T3, T5, T6, T10 ran on local Postgres 17 only.
  - Existing shops: the 30-line expense limit needs one publish.
- Stage 6 (shop roles). Applied to dev 2026-11-17; SQL tests 010–200 all pass there. Advisors after applying: health
  clean; security only the existing accepted kinds (the new member/invite RPCs under «authenticated can execute SECURITY
  DEFINER», `shop_members` under «RLS enabled, no policy» = no client table access by design); performance one new INFO,
  L114. Still NOT verified:
  - The deployed (Vercel) client: it must be this branch's build now that `my_shops` and the role guards are live on dev.
  - Nothing viewed in a browser: shop list with role badges, tabs per role, «Συνεργάτες» card, InviteScreen.
  - The real invite round trip: the email link opened on a phone, signup, the confirmation email, then «Αποδοχή»;
    the pending invite resumed after a password login in another browser.
  - Two office people in one browser (owner and manager taking turns): each sends only their own queued «Σήμερα» edits.
  - A manager removed while «Σήμερα» is open (writes refused at once; the open channel keeps receiving until rejoin or
    token refresh — the accepted realtime limit).
- Stage 5 (multiple closings per day). Applied to dev 2026-11-17; SQL tests 170, 180, 080, 090, 100, 110, 130, 160 pass.
  Still NOT verified:
  - Real phones: the start-next flow with two phones, in both cash modes (`separate`: empty boxes; `running`: expenses
    carried over), the «Nο κλείσιμο από M» header, the share card label, `wrong_closing` notices on the second phone.
  - An old cached phone bundle in a shop that turns on several closings (expected from the code: fine until closing 2
    starts, then every write/submit is `wrong_closing` → `unknown` in the old build).
  - SQL files 010–070, 120, 140, 150 not re-run after these migrations; the performance and health advisors not checked.
  - `ClosingPlanCard` and the history day selector never viewed in a browser (the dev shop's plan was set to 3 closings /
    `'separate'` through the owner app after the apply; today's open closing stays pinned at plan 1).
  - The deployed (Vercel) client must be this branch's build: the history payload shapes changed, an older client cannot
    read «Ιστορικό».
  - `ClosingPlanCard` and the day's closing selector/«Σύνολο ημέρας» never viewed in a browser.
  - Declined by the final review (L112): in `running` mode an owner correction of closing 1's expenses does not reach
    lines already copied into closing 2.
- Legal fixes (branch `legal-fixes`). Done 2026-11-16 on dev via the connector: the privilege probe of plan
  `2026-11-14-legal-fixes` Task 3 Step 1 passed (a `security definer` function called as `authenticated` deleted an
  `auth.users` row; rolled back), so no Edge Function is needed; the `auth.sessions` columns `user_id`, `created_at`,
  `updated_at` exist; migration `20261115000001_erasure` applied (remote version `20261115…`, name
  `20261115000001_erasure`); `160` run whole — all of T1–T12 pass, nothing left behind; `pg_cron` job `purge_stale`
  scheduled `30 3 * * *`, active. Security advisors: one new category, `cron.job`/`cron.job_run_details` "anonymous
  access policies" — pg_cron's own `username = current_user` policies; `anon`/`authenticated` have no `usage` on
  schema `cron`, so not reachable (accepted). NOT verified: the regression re-runs `020`, `060`, `110`, `140`, `150`
  after the migration; the first real nightly run of `purge_stale` (check `cron.job_run_details`); the manual owner
  check of Task 4 Step 5 (erase a cashier → history shows «Διαγραμμένος υπάλληλος …»; delete a shop while a phone is
  open → entry screen; delete the account → login screen, the email can sign up again).
  Also not verified: a phone whose anonymous identity was purged after 30 idle days (expected: the sign-in fails, a new
  anonymous session is created and the stored key re-joins silently — never seen on a device); lawyer review of the
  texts (A5); the Supabase and Vercel DPAs (A2); the ownership letter for tameioV2 (A1).
- H25 (presence throttle + reopen after a server close): unit tests only. Not yet checked on a real phone: fast entry
  across many boxes stays «live», no new `ClientPresenceRateLimitReached` in the realtime logs, and a forced server close
  comes back live in ~10 s. The exact per-client limit is not documented; 1 s was chosen with margin.
- Review fixes 2026-11-11 (M38, L87–L89), NOT verified: the 15 s timeout has only run against fakes — not on a real
  phone with a stalled network (devtools throttling "offline after connect", or a captive Wi-Fi), and not that
  supabase-js surfaces the timeout to `mapDeviceError`/`mapError` as `Error: request_timeout` / `AuthRetryableFetchError`
  against the real API. Also check one owner GET screen (settings or staff) as well as the phone gate, to see the ≈ 67 s
  case once.
- Stage 4 (store link entry), NOT verified:
  - Real-device happy path (plan Task 7 Step 5), needs the user with the deployed stage-4 build: owner «Συσκευές» →
    scan the QR with the phone camera → name + PIN → register; clear site data → open the link again → name + PIN;
    home-screen app: type the code; «Νέος σύνδεσμος» → the phone lands on the entry screen with «Ζήτα τον νέο
    σύνδεσμο»; «Αφαίρεση» on a signed-in phone → signed out, comes back by itself; print preview shows only the card;
    the code card at 360 px width (M34).
  - Supabase Auth settings: no session time-box and no inactivity timeout; anonymous sign-ins enabled. Not checked
    by the agent (the connector cannot read them).
  - Two phones joining at the same moment (single-transaction SQL tests cannot interleave).
  - QR scan from a printed card; iOS 7-day storage eviction recovery in practice (needs the stored key to survive or
    the link to be reopened).
  - Live PostgREST error codes of `join_shop` (`invalid_code`, `other_shop`) as mapped by `mapDeviceError`, against
    the real API.
- Plan 2 on a real phone: layout, Web Share with files (iOS Safari / Android Chrome), camera/gallery
  picker for the Z photo, html-to-image output quality, dark mode, safe-area insets.
- A full closing entered in both V2 and Tameio4All at the till, compared line by line.
- Vercel deploy URL (set up by the owner; see README).
- Production Supabase project not created yet; anonymous sign-ins not yet enabled in the dashboard
  (needed before Plan 4); migrations applied via the connector, so remote migration versions are
  timestamps chosen by Supabase, not the file names.
- Plan 4a's manual end-to-end check (Task 14 Step 5) has not been run: Supabase dashboard redirect
  setup (Site URL, redirect URL allow-list, Confirm email), sign-up/confirm/reset email links
  including the same-browser PKCE rule, building out the Join Juice shop (float, channels, ΜΕΤΡΗΤΑ/
  ΕΣΟΔΑ totals, preview vs V2 numbers, publish, staff + PINs, store link), and the two-tab publish
  conflict dialog. Needs the human owner against the dev project (`fstfuhogvsdaiwpfdmep`).
- Owner UI on a real phone.
- The anonymous-session (paired phone) warning on owner sign-in, against a real paired phone — Plan 4b.
- Supabase free-tier auth email rate limits under real use.
- Stage 1 (phone sign-in + server submit) end-to-end in a real browser pair, NOT run. Needs the user:
  1. Supabase dashboard (project `fstfuhogvsdaiwpfdmep`) -> Authentication -> Providers (Sign In / Providers) -> enable **Anonymous sign-ins**. Not done by the agent; without it pairing fails.
  2. `npm run dev`. Browser profile 1: sign in as owner at `#/owner`, create/open the shop, add staff ΜΑΡΙΑ with a PIN, copy the store link.
  3. Browser profile 2 (a clean profile, no owner session): open the store link on the entry screen, sign in as ΜΑΡΙΑ with the PIN, fill a closing, submit.
  4. In the SQL editor: `select inputs, business_date, staff_id from public.closings order by created_at desc limit 2;` -> inputs has `schema: 2` and each expense has `id` and `addedBy {kind:'staff', id}`.
  5. Submit again (reopen the submit sheet) -> a second row exists.
  6. Sign out on the phone -> only the sign-in screen is shown (no register fields). Also check a wrong PIN x5 locks the cashier.
  7. Owner settings: set the day-change time -> the screen shows «Ισχύει από» (the first day it applies); the phone's next load keeps today's date until then.
  8. Live PostgREST error codes (`invalid_code`, `not_a_device_session`, 42501 for a browser without an auth session) as mapped by `mapDeviceError` were never seen against the real API.
  9. Shared browser: on the paired browser (profile 2), sign in as owner at `#/owner` (confirm the unpairing warning), then sign out; reload the app -> the entry screen (not the old cashier's register, not «Εκτός σύνδεσης»).
  10. Offline return: with the register open, go offline (devtools) and reload -> «Εκτός σύνδεσης», Υποβολή disabled; go online -> the banner disappears without a manual reload and Υποβολή works.
  11. H13 against real auth-js: a paired phone left closed past its access-token expiry (~1 h), opened in airplane mode -> the cached register with «Εκτός σύνδεσης», not the pairing screen; back online -> live register. Only covered by fakes/stubs so far.
- Stage 1 on real phones: iOS Safari / Android Chrome pairing and sign-in, offline cached context on a real device, the sign-in screen with the on-screen keyboard.
- Stage 1 SQL tests were pasted into `execute_sql` with comment lines stripped (content otherwise identical); they ran as the connector's role, as the README describes.
- Stage 2 (live shared closing), NOT run on real devices. Needs the user:
  1. Supabase dashboard (project `fstfuhogvsdaiwpfdmep`) -> Realtime -> Settings: confirm Realtime is enabled and that **Allow public access** is off (the channel is private; off is fine) — nothing was changed by the agent. Authorization is on by default; the policies on `realtime.messages` are in the stage-2 migrations. Partitions exist on dev (created by the Realtime service); no dashboard toggle is needed for them.
  2. Two real phones (two paired devices, two cashiers) plus the owner browser on «Σήμερα»: type into the same box at the same time — last write wins, the other phone/owner sees the value arrive, the presence pills show who is on.
  3. Airplane-mode edit and reconnect: type on a phone offline, restore the network -> the edit lands once (queue replay); type the same box on another device meanwhile -> `stale` adopts the server value.
  4. Private-channel auth for an anonymous phone session: a paired phone with a signed-in cashier subscribes to `shop:<id>` (join must succeed); after sign-out / device revocation it must lose the channel. Only the SQL helper (`can_use_shop_topic`) and the policies were exercised, never a real WebSocket join.
  5. Presence on dev: tags appear and disappear on join/leave (the insert policy allows only `presence`; if Realtime needs another `extension` value for presence the tags break — R7).
  6. Cheap Android phone: `backdrop-filter` blur + realtime updates while typing (jank, battery), and the on-screen keyboard.
  7. Submit from two phones around the same time: the second gets `draft_changed`, reviews, resubmits; `last_submit` and the `submitted` broadcast show on the other devices.
  8. A new shop day while a phone is open: edits of the old day are dropped with the notice, the register reloads onto the new day.
- Stage 3 (owner history and corrections), NOT verified:
  - The same-key race and the owner-vs-staff-submit locking in `owner_save_closing` (advisory lock + `open_closings … for update`, the relock lookup) are written but exercised by no test: single-transaction SQL tests cannot interleave two sessions.
  - Manual checks, needs the user in a real browser against dev:
    1. Submit twice from a phone, open «Ιστορικό», check the list totals against the register's Σύνοψη, open the day, correct an amount, confirm the phone register and «Υποβλήθηκε …» are unchanged and the list shows «διορθωμένο».
    2. Two owner tabs correcting the same day → the conflict dialog, both choices («Φόρτωση νέας», «Αποθήκευση πάνω της»).
    3. A phone resubmitting while the owner's editor is open on today.
    4. A missed day (open closing, no submit, after the day change) appears as «Δεν υποβλήθηκε» and can be filed.
    5. Five tabs and the day detail on a real phone (360 px wide).
    6. A year-long range on a shop with real data (response size, render time).
- Realtime partitions are created by the Realtime service, not by us: if it is idle for days (free tier), `realtime.send` would only WARN and broadcasts would silently stop until traffic recreates them. Not observed; re-check with the 080 skip NOTICE (`select count(*) from pg_inherits where inhparent = 'realtime.messages'::regclass`).
- Security review 2026-11-14, NOT verified:
  - The CSP (`vercel.json`, L95) on a real Vercel deployment: share card, QR, print, and the realtime websocket under the policy.
  - A real-device check that five wrong PINs lock the phone and the screen shows the end time (and «αύριο στις» for a long lock).
  - Real-device 6-digit sign-in, and an owner resetting PINs after the cutover («Χωρίς PIN — όρισε νέο»).
  - The lock / advisory-lock races: a SQL file is one transaction, so two interleaved sessions were never tested.
  - Supabase dashboard settings: leaked-password protection (L94), email confirmation for sign-up, the anonymous sign-in rate limit / captcha.
  - The deployed client together with the DB (deploy order above); nothing was tried against a production build.
