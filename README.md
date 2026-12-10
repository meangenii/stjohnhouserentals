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
- Open the local CMS at `http://localhost:5173/admin?tab=stjohnlinks`. Firebase Google sign-in authorizes `localhost`; the dev server redirects numeric loopback `/admin` URLs there, preserving the selected editor section.
- `/admin` supports localhost-only Firebase auto sign-in through `VITE_ADMIN_AUTO_LOGIN_EMAIL` and `VITE_ADMIN_AUTO_LOGIN_PASSWORD` when you want live editing without the manual sign-in form on every session.

Start with these docs:

- [HOWTO.md](./HOWTO.md)
- [DESIGN.md](./DESIGN.md)
- [AGENTS.md](./AGENTS.md)
- [STJOHNLINKS.md](./STJOHNLINKS.md): separate St. John Links frontend, single-section shared CMS editor, and Firebase setup.

## Editor access

Editing locks identify each browser tab with a lease retained across same-tab refreshes. Active tabs send a heartbeat every 15 seconds. When entering an editor, your account can reclaim its own abandoned lock after two minutes without activity. Another account's lock always requires **Take Over Editing**. A suspended tab that loses its lease must take over before saving again. Ownership checks and releases are transactional so an old tab cannot save through or delete the replacement lease.

If the editor reports another tab under your account, close any other editor tabs and choose **Take Over Editing** to continue immediately. This changes editing ownership; it does not restore or overwrite page content. Deploy Functions to apply changes to the lock policy. Run `npm run test:edit-locks` for the local mocked lock regression checks.

The Social photo picker includes the selected property's saved hero and gallery photos, plus matching property media-library images, with duplicate URLs removed. It refreshes the media library when the selected property changes. This frontend change requires a Hosting deployment. Gallery-picker regression checks run with `npm run test:social-posts`.

## Social video posts

In the admin Social composer, select a property, enter a caption, choose platforms, then select an image or choose a video from your PC. The video preview and advisory size, format, duration, and width checks run locally in the browser. Warnings never disable publishing. The browser cannot fully verify codecs; MP4/MOV with H.264/HEVC video and AAC audio works best. The 300 MB Instagram size warning is conservative guidance, not a CMS upload limit.

Choosing a video does not upload it. On Publish, an authenticated admin endpoint checks the property and creates a single-object resumable Storage upload session. The browser sends the original file directly to Storage with upload progress, then submits its download URL for publishing. No video bytes pass through Cloud Functions, and the CMS does not convert, compress, or transcode videos. Storage rules remain closed to arbitrary client writes. Uploads use `social-videos/<property>/<unique-file>` and are retained for post previews and retries. Completed uploads are reused if publishing fails before the CMS responds. Abandoned uploads may remain in Storage.

Videos publish through Facebook's Page video endpoint and Instagram's Reels endpoint. Instagram's own processing is checked before publishing, for up to five minutes. The post history retains the video for previews and retries; caption edits retain the attachment. Platform processing or format errors appear with the post. Deploy both Hosting and Functions for these changes. Resumable sessions include the browser Origin for Storage CORS; no client Storage permission change is required. Run `npm run test:social-posts` for mocked publishing, direct upload authorization, and browser warning checks.

API references: [Meta Instagram publishing collection](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api) and [Facebook Page videos](https://developers.facebook.com/docs/graph-api/reference/page/videos/).

## Invoice Reporting Periods

Invoice social searches recognize `Serenity Villa` (including hashtags and hyphenated links) as an alias for `Serenity Vista Villa` on Facebook and Instagram. Known aliases live alongside `getPropertyMatchTerms` in `functions/src/socialPostRepository.js` and apply only to the matching property. Deploy Functions to enable the search change, then use **Refresh stats** on an existing draft invoice to replace its saved social statistics for its existing reporting period. This code change does not update saved invoices or property names. Run `npm run test:social-posts` for matching regression checks.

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

### Delete a property

In the Firebase admin property editor, select a saved property and choose **Delete property**. Confirming removes the listing from the public site and removes its referenced Firebase images from active Storage paths and the media library, including pasted URLs from the configured bucket. Private recovery copies are retained before any existing file is removed. Images referenced by another property, charter, structured page, or site shell (including stored drafts and published versions) are kept. External images, other buckets, St. John Links assets, and unreferenced files are not deleted.

The authenticated admin endpoint is `POST /admin/properties/delete` with `originalSlug` and `expectedUpdatedAt`. A pending deletion blocks property edits and hides the public listing while images are removed. If cleanup fails, select the property and retry **Delete property**; completed image deletions are safe to retry. An empty deletion envelope prevents automatic seed synchronization from recreating the property; its private recovery record retains the draft, publication, and recovery paths. Recovery objects are under `private/property-deletions/` with public download tokens removed. Explicit owner recovery/reset operations can replace that marker. Deletion is disabled on staging because its storage is shared with production.

Content and media write requests use a shared Firestore operation gate; deletion acquires exclusive access so another editor cannot add a shared reference while image cleanup runs. Stale editor requests containing previously deleted Firebase image URLs are rejected. Expired operation leases recover after eleven minutes (longer than the API execution limit).

Run `npm run test:property-deletion` for isolated deletion checks and `npm run test:editor-api-emulator` for the authenticated workflow against Auth, Firestore, Functions, and Storage demo emulators. Deploy both Hosting and Functions using the documented Firebase deployment flow to enable the action.
