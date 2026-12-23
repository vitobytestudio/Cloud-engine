# Merchant browser-storage security review

**Review date:** 2026-11-29  
**Scope:** `platform-concept/site/merchant.js`, its IndexedDB outbox, password-change/offline-unlock paths, and the focused checks in `scripts/security-audit.mjs` and `scripts/browser-audit.mjs`.

## Result

The merchant data cache and pending-operation outbox are now stored as an AES-256-GCM envelope in IndexedDB after a successful password-authenticated login. The AES key is non-extractable and derived with PBKDF2-HMAC-SHA-256 (600,000 iterations) from the merchant account password and a per-store random salt. Each write uses a fresh 96-bit IV; the store identifier and envelope version are authenticated as additional data. The password, derived key, and a standalone password verifier are not written to the new-format record.

Payload fields encrypted together include cached workspace details, cached products and statistics, analytics, invoices, pending merchant actions, and active sync-batch state. The store slug, salt, scheme/version, last-verification time, lock/disabled flags, and other small authorization metadata remain readable in IndexedDB. User-requested JSON/CSV exports are intentionally plaintext downloads.

The review also checked migration and mutation behavior. Legacy records are re-encrypted only after a successful cloud-password login or successful legacy offline-password verification. Until that migration, code paths do not expose legacy sensitive records to normal outbox reads or write new sensitive payloads in plaintext. IndexedDB updates compare the stored record inside a read-write transaction and retry conflicts to avoid silently losing cross-tab updates. A cloud session restored without an in-memory key now requires explicit password unlock/sign-in before opening the app, preventing actions on a second device from failing later when the encrypted local queue is written. Locking clears the in-memory key after updating lock metadata. Password changes re-encrypt with the new password, using the supplied previous password when the in-memory key is unavailable.

## Checks performed

- `npm run check` — **passed**; existing site checks and the new focused security tests passed.
- `node scripts/security-audit.mjs` — **passed** against the actual crypto helper functions in `merchant.js`: round-trip workspace/outbox payload, no sensitive plaintext in a representative raw IndexedDB envelope, fresh IVs, wrong-password rejection, ciphertext-tampering rejection, store-swapping/AAD rejection, legacy plaintext access guards, lock-key clearing, and cross-tab conflict detection.
- JavaScript syntax checks and `git diff --check` — **passed**.
- The Playwright browser audit ran locally against the isolated Wrangler Worker with mocked API responses and a bundled Chromium runtime. **Passed** on desktop (1440×1000), mobile (390×844), and narrow mobile (320×740): raw IndexedDB inspection/decryption/tamper rejection, password rotation, fresh-page password unlock, wrong-password UI rejection, lock/unlock, offline outbox operations, sequential sync, and mocked route/layout flows. On desktop, it also logged two distinct merchant workspaces into the same browser profile and confirmed separate IndexedDB records, correct per-account decryption, and rejection of cross-account passwords. The test exposed and helped fix three edge cases: metadata mutation aliasing during compare-and-write, use of store state before it was initialized on a fresh device, and an undeclared snapshot in offline fallback. The full local browser audit passed after those fixes.
- Production smoke checks previously validated the public/signup/private-workspace routes. The local browser audit mocks API behavior; it does not prove live D1 correctness, provider availability, or production behavior under real user traffic.

## Residual risks / limits

1. This is encryption at rest against casual inspection of IndexedDB, **not** protection against same-origin XSS, malicious extensions, malware or a debugger running while the workspace is unlocked, or compromise of the browser/device. Such code can access the cleartext after unlock.
2. PBKDF2 does not prevent offline password guessing against a copied profile. Strong account passwords remain important; a sufficiently weak password can be guessed. No server-held secret or key escrow is used.
3. Previously stored plaintext remains plaintext in the existing database until a successful password-authenticated migration. Do not treat legacy browser profiles as protected until the merchant signs in with the current release and password.
4. Clearing browser data or losing the account password destroys the only means to decrypt the local cache; the server remains the source of truth for synced data, but unsynced offline operations may be unrecoverable.
5. Exports are unencrypted files under the user's control. This change does not encrypt browser profiles, backups, swap, or filesystem-level copies.
6. This review is an internal focused code/security pass, not an external third-party audit, a production deployment assessment, or a test of the live service. No production endpoint or unrelated tenant was probed.
