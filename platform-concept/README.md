# Sayyer public site and manager UI

`site/` contains the public Sayyer website and the private manager interface. The production Worker serves the public marketing pages at `/` and exposes the manager only through its owner-selected concealed route; admin APIs still require the owner login and signed session. The public site is Arabic-first with English and French translations, a warm orange / carbon-black / white identity, and a Three.js hero scene with Motion-driven reveals.

## Build and local preview

From this directory:

```sh
npm ci
npm run check
python3 -m http.server 4173 --bind 0.0.0.0 --directory site
```

`npm run check` validates translations, fonts, security boundaries and Latin digits, then bundles Three.js and Motion locally into the ignored `site/landing.bundle.js`. The deployed page makes no third-party runtime requests for those libraries. For full API use, run the local Worker instructions in `../platform-core/README.md` instead of the static file server.

## Preview and production

GitHub Actions deploys this concept to an isolated review Worker and runs a Chromium audit on desktop and narrow screens. That preview uses synthetic API responses only. The production Worker is deployed separately by `.github/workflows/sayyer-production.yml`; its public home, manager routing and API share one origin.

## Product truth

- The public site clearly shows the agreed seven-day free trial.
- Paid plan amounts still need owner approval; no amounts are invented in the page.
- Self-service merchant signup and full per-store dashboard provisioning are not yet implemented. The public CTA currently leads to trial/plan information rather than falsely claiming a store has been provisioned.
- The operational dashboard/API is real, but automated browser review mocks its API and is not a production penetration test.
- Local fonts and their SIL OFL notices are included in `site/assets/fonts/`.
