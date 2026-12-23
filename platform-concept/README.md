# Sayyer public site and manager UI

`site/` contains the public Sayyer website and the private manager interface. The production Worker serves the public marketing pages at `/` and exposes the manager only through its owner-selected concealed route; admin APIs still require the owner login and signed session. The public site is Arabic-first with English and French translations, a warm orange / carbon-black / white identity, and a Three.js hero scene with Motion-driven reveals.

## Build and local preview

From this directory:

```sh
npm ci
npm run check
python3 -m http.server 4173 --bind 0.0.0.0 --directory site
```

`npm run check` validates translations, fonts, security boundaries and Latin digits, then builds an ignored, small `site/assets/js/landing.js` entry plus hashed Three.js and Motion chunks. The page loads the visual effects only when appropriate: the Three.js hero waits until it approaches the viewport, animations wait for idle time, and both are skipped for data-saver/2G or reduced-motion preferences. The core layout and dashboard illustration work without either library; generated chunks use immutable caching while the entry stays revalidated. For full API use, run the local Worker instructions in `../platform-core/README.md` instead of the static file server.

## Preview and production

GitHub Actions deploys this concept to an isolated review Worker and runs a Chromium audit on desktop and narrow screens. That preview uses synthetic API responses only. The production Worker is deployed separately by `.github/workflows/sayyer-production.yml`; its public home, manager routing and API share one origin.

## Product truth

- The public site clearly shows the agreed seven-day free trial.
- Paid plan amounts still need owner approval; no amounts are invented in the page.
- Self-service merchant signup and full per-store dashboard provisioning are not yet implemented. The public CTA currently leads to trial/plan information rather than falsely claiming a store has been provisioned.
- Merchant workspace caches and pending operations are encrypted in IndexedDB with AES-256-GCM; the key is derived from the account password with PBKDF2-SHA-256 (600,000 iterations) and is held only in memory while unlocked. Each device requires an explicit password sign-in/unlock after a fresh session restore before local actions can be queued. Existing plaintext records are migrated only after password verification; records that cannot be unlocked are not served as plaintext. Downloaded exports remain plaintext by design.
- This protects data at rest from casual inspection of browser storage, but not from malware, developer tools, or XSS running in an unlocked session, weak-password offline guessing, or browser/device compromise. Password changes re-encrypt the local payload when the current key is available; otherwise it remains locked until the new password is verified.
- The automated browser review mocks its API; encryption and tampering checks are included, but this is not a production penetration test or independent third-party certification.
- Local fonts and their SIL OFL notices are included in `site/assets/fonts/`.
