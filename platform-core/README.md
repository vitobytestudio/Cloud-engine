# Platform database foundations

**Status: draft schemas, SQLite-tested; not provisioned or deployed.** These D1 schemas are an early foundation for a platform control plane and shared tenant-data shards. They do not imply a decision to create one database per store, and they do not implement a complete production platform.

## Safety boundary

The Wrangler files in this directory use deliberately local-only commands and placeholder database IDs. The commands below include `--local`; they do not create or modify a Cloudflare D1 database. Do not remove `--local` or substitute production configuration without a separately reviewed deployment plan, a confirmed Cloudflare account/binding setup, and explicit approval. Local state is stored by Wrangler under `.wrangler/` (ignored by Git).

No admin password, login secret, or session secret belongs in SQL, source code, or logs. A Worker must receive credentials using Cloudflare Worker Secrets; GitHub Secrets is only the protected CI/deployment source. This does not encrypt database contents. `field-crypto.js` now provides tested AES-256-GCM field-encryption primitives with random nonces, context binding, versioned envelopes, and key rotation support. They are not yet wired to production data writes, and no encryption key has been created or installed.

## Schemas

- `database/control-plane.sql` is the current fresh-install schema snapshot; `database/control-plane-migrations/` carries ordered changes, currently `0001_initial.sql` and `0002_totp_replay_protection.sql`. This plane holds the synthetic admin identity, store registry/trial metadata, shard assignments, payment/subscription metadata, audit, login throttling, and consumed TOTP step.
- `database/tenant-shard.sql` and `database/tenant-shard-migrations/0001_initial.sql` are the matching baseline for tenant-scoped products, sales, purchases, inventory movements, offline-sync receipts, and audit. Tenant IDs are included in composite keys, but application authorization and tenant-scoped queries remain mandatory.
- Node tests apply the ordered control-plane migrations to a fresh in-memory database and compare the resulting table set to the current snapshot; the tenant-shard baseline is asserted byte-identical to its tested schema. Wrangler records migration application in its local migration history.

These are initial schemas, not an approved final business model. In particular, trial-expiry policy, subscription durations, payment workflow, shard capacity and placement, retention, backup/restore, and actual field-encryption key management still require design and review. SQL-level tests cannot prove application authorization or production isolation.

## Checks and isolated local D1

Requires Node.js 22.13+ for built-in `node:sqlite` and network access to npm for the pinned Wrangler CLI:

```sh
npm run test:schema
npm run apply:both-local
```

The first command creates fresh in-memory SQLite databases and checks schemas, tenant constraints, payment/subscription linkage, encryption helpers, and the admin API flow. The second applies tracked migrations to isolated local Wrangler D1 databases and seeds one synthetic logical shard. It is safe to rerun; reset only the local Wrangler state when needed.

## Admin API foundation (not production-ready)

`worker.js` adds a deliberately small API surface:

- `POST /api/admin/login`: requires the configured admin login secret, and requires a TOTP code only when optional TOTP MFA is configured; checks exact Origin and applies a five-attempt/15-minute fingerprint throttle (30-minute block). The raw IP and submitted credentials are not stored; a TOTP step cannot be replayed.
- `GET /api/admin/session`: validates an HMAC-signed, eight-hour session against the current admin `session_version`.
- `POST /api/admin/logout`: checks Origin and CSRF, revokes the owner's sessions, writes a minimal audit event, and clears the secure cookie.
- `GET /api/admin/stores`: authenticated list of up to 200 stores, excluding owner contact fields.
- `POST /api/admin/stores`: creates a seven-day trial, a logical shard assignment, an empty tenant registry row, and an audit event. Optional owner name/contact fields are AES-GCM encrypted before writing.

The public marketing site is served at `/`; the manager HTML asset is denied at its direct filename and served only through the concealed alias chosen by the platform owner. The alias is stored as a SHA-256 digest in the Worker source rather than plaintext because this repository is public. This path is only obscurity: the actual sign-in, rate limit, and signed session remain the security boundary. The dashboard is served with the Worker and uses these same-origin API routes. The local setup has one statically bound synthetic shard. Creating records across two D1 databases cannot be one atomic transaction; the handler removes the tenant stub if the control-plane batch fails, but an interrupted cross-database operation still needs reconciliation before production. Trial-expiry enforcement, payment verification/activation, and multiple-shard routing are not implemented.

The worker fails closed unless `ADMIN_LOGIN_SECRET`, `SESSION_SECRET`, `ADMIN_ORIGIN`, and the D1 binding are configured. The admin code and session secret are rejected below 32 UTF-8 bytes. A separate TOTP Worker Secret can enable MFA and replay protection; until it is configured, the owner code is the only login factor, protected by the session boundary and rate limit. Use different high-entropy values for login and session secrets; prefer independently generated random values, not human-chosen passwords. If production `PLATFORM_SESSION_SECRET` is omitted but an owner secret is configured, deployment derives a stable domain-separated session-signing secret from that high-entropy owner secret. Supplying a distinct session secret later replaces that derived value and revokes existing sessions. In a real deployment, provide secret values as Cloudflare Worker Secrets; if deploying from GitHub Actions, store their source values in GitHub Secrets and pass them only to `wrangler secret put`—never place values in `[vars]`, source files, workflows, or logs. Field keys use separate, versioned Worker Secrets such as `FIELD_ENCRYPTION_KEY_V1`. Supply either canonical base64url for 32 random bytes or a high-entropy random text secret of at least 32 UTF-8 bytes (punctuation is accepted); text secrets are converted to a fixed-size key with domain-separated SHA-256. Retain each version unchanged for decryption during rotation. Do not use one key for sessions, login, and field encryption. The store-creation route encrypts optional owner fields before writing; no other fields are currently encrypted by the Worker. TOTP enrollment/recovery, admin-secret rotation, authorization roles beyond the seeded owner, monitoring, and operational recovery procedures are not implemented.

For a local full-stack preview, run `npm run apply:both-local`, create a **throwaway local** `.dev.vars` file with test-only values for `ADMIN_LOGIN_SECRET`, `SESSION_SECRET`, and `ADMIN_TOTP_SECRET` (never production credentials), and then run `npm run dev:local`. To create stores with owner details, also configure local `FIELD_ENCRYPTION_ACTIVE_VERSION` and `FIELD_ENCRYPTION_KEY_V1`. The Worker serves the dashboard and API from one origin, with only local control/shard D1 bindings. Its Origin is restricted to `http://localhost:8787`. Remove the local credential file when finished; this does not configure any Cloudflare account or remote secret.

The automated worker tests use disposable in-memory SQLite and synthetic credentials/TOTP fixtures. They cover authentication, MFA, origin/CSRF, throttling, session revocation, response minimization, and fail-closed behavior; they are not a penetration test or production security certification.

Production publishing is defined in `.github/workflows/sayyer-production.yml`; it creates/reuses dedicated D1 databases and deploys the dashboard/API to `sayyer-platform.<account>.workers.dev`. The workflow consumes `CLOUDFLARE_API_TOKEN` (or `CF_API_TOKEN`), `PLATFORM_SESSION_SECRET`, and `PLATFORM_FIELD_ENCRYPTION_KEY_V1` from GitHub Actions Secrets. The owner login value is read from `PLATFORM_ADMIN_LOGIN_SECRET`, with `OWNER_SYMBOL` supported as an alias; without either secret, admin sign-in remains fail-closed. `PLATFORM_ADMIN_TOTP_SECRET` is optional and enables MFA when supplied. No custom domain is configured, and a successful Worker deployment does not make the platform production-ready until onboarding, per-store template provisioning, expiry enforcement, backups, and recovery are completed.
