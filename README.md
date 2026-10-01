# St. John House Rentals Rebuild

Phase one is a React rebuild of the current public site using Firebase Hosting for the frontend and Cloud Functions for backend endpoints. The current admin workspace now covers the Firebase-backed site shell, structured pages, rental properties, and charter listings.

## Current Status

- The shared site shell and major custom public routes now read structured seed content from `shared/siteContent.js`.
- All current public routes now render through the structured content layer instead of `SnapshotPage`.
- Rental property detail pages now select an explicit template variant from property data at render time, with the live snapshot defaulting to the live-parity `fully-sectioned` variant.
- Rental properties now read directly from the live Firestore catalog in `firebase` mode when the frontend targets the deployed API, while site shell, structured pages, and charters continue through `siteApi`.
- Live site and property imagery can now be migrated out of the legacy host into Firebase Storage, with media records tracked in Firestore under `cmsMediaLibrary`.
- Active site shell, structured page, property, and charter images are now expected to use Firebase Storage URLs only; admin saves reject bundled or third-party image URLs.
- `npm run content:generate` writes the Functions-safe content artifacts under `functions/src/generated/` before build, emulators, or deploy.
- `siteApi` exposes structured page content plus rental and charter endpoints, including authenticated admin write endpoints for Firebase-backed site shell, page, property, and charter editing.
- Owner-only admin endpoints protect backup, staging cutover, and seed-reset operations separately from ordinary CMS editing.
- Route-level navigation uses the local browser-history router in `src/lib/router.jsx`; the app does not depend on `react-router-dom`.
- `npm run dev` keeps the frontend on `/api` and proxies those requests through the deployed Firebase Hosting `/api` rewrite by default; set `VITE_USE_FUNCTIONS_EMULATOR=true` to point it at `127.0.0.1:5001` while running `npm run emulators`.
- `/admin` supports localhost-only Firebase auto sign-in through `VITE_ADMIN_AUTO_LOGIN_EMAIL` and `VITE_ADMIN_AUTO_LOGIN_PASSWORD` when you want live editing without the manual sign-in form on every session.

Start with these docs:

- [HOWTO.md](./HOWTO.md)
- [DESIGN.md](./DESIGN.md)
- [AGENTS.md](./AGENTS.md)

## Invoice Reporting Periods

The Clients analytics panel and new invoices use `src/lib/invoicePeriods.js` for the same annual statistics window. An explicit property renewal date starts the billed service year. Without one, a past subscription start establishes the anniversary: bill the renewal following the last completed subscription year (or the first renewal if the initial year is still underway). A future subscription start remains the first service start. Statistics cover the preceding subscription year, ending the day before the billed year starts. For example, a June 1, 2025 subscription with no renewal date, viewed in September 2026, bills June 1, 2026 through May 31, 2027 and reports June 1, 2025 through May 31, 2026.

Missing dates require setting property billing through the admin UI; they do not fall back to recent traffic. Derived anniversaries do not modify billing records, and existing invoices retain their stored periods. Run `npm run test:invoice-analytics` to check invoice/PDF contracts and browser agreement between Clients and invoice generation.

Useful commands:

```bash
npm install
npm run dev
npm run check
npm run firebase:doctor
npm run emulators
npm run deploy
npm run deploy:firestore
npm run deploy:storage
npm run media:migrate
npm run seed:firebase-data
npm run snapshot:site
npm run analyze:listings
npm run audit:property-template
```
