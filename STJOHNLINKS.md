# St. John Links

Separate public React frontend and shared Firebase project. Editing is available only through the St. John Links tab in the St. John House Rentals admin; the Links frontend has no editor entry point. The rental site's public routes and hosting configuration stay unchanged. Source lives in `sites/stjohnlinks` and `src/stjohnlinks`.

## Development and checks

- `npm run dev:links`: local preview on port 5174, using the root Firebase environment and API proxy. When the Firestore emulator is intentionally empty, the Functions emulator reads the deployed public House Rentals APIs so shared vacation-rental, property-for-sale, dining, ferry, barge, car-rental, and charter records remain visible without seeding or writing emulator data.
- `npm run build:links`: independent `dist-stjohnlinks` artifact.
- `npm run test:links`: in-memory tests for source adapters, public projections, exclusions, draft/publish boundaries, stable identities, combined order, revision conflicts, and authentication.
- `npm run test:links:browser`: with the preview running, checks layouts, navigation, animation, accessibility, ordered directory rendering, and editor exclusion/order/save interactions. Fake authentication and in-memory API responses are used for editor tests; no live writes occur. Screenshots go to `test-results`.
- `npm --prefix functions run lint`: Functions checks, including the shared ESM catalog model.

The dev frontend can read existing public source APIs when the new directory endpoint returns 404. This fallback is development-only and read-only. It does not emulate a save, invent local settings, or bypass authentication. In this mode the authenticated editor shows the shared inventory with saving disabled. Deploy the new API to enable real exclusions, order changes, and Links-only entries. For write testing use the existing emulator environment, never production without explicit authorization.

## Shared catalog

`functions/src/linksSharedCatalog.mjs` is the pure adapter and ordering model used by Functions and the local preview. `linksSharedSources.js` reads only published structured pages, property summaries, and charters through the existing public repository readers. It never calls seeding or saving methods.

Source mapping:

| Category | Shared source |
| --- | --- |
| Charter Boats | Published active charter records |
| Weddings | Dedicated published `weddings.directory.entries` or `directory.companies`, when present |
| Information | Dedicated published `information.directory.entries` or `directory.companies`, when present; page-summary links are not treated as Information resources |
| Car Rentals | `stJohnCarRentals.directory.companies` |
| Vacation Rentals | Published active property summaries |
| Property For Sale | `propertyForSale.details.contact` |
| Dining | `localAttractions.dining.sections[].restaurants` |
| Ferry and Barges | Passenger ferry routes and car-barge operators |
| Scuba Diving | Dedicated published `scubaDiving.directory.entries` or `directory.companies`, when present |

Read-only inspection on October 28, 2026 found 13 car-rental companies, 73 dining entries, 70 rental properties, six charters, a real-estate contact, ferry routes, and barge operators. No dedicated structured Weddings or Scuba Diving lists were present. Those categories can receive Links-only entries or future dedicated structured sources; no businesses are fabricated from prose or placeholder content. Many dining records contain telephone/location information without a website; the directory preserves this accurately.

Shared records are resolved on every directory request. Publishing a change in the source CMS updates Links on the next fetch, without copying records or republishing Links. Source drafts and inactive records never enter this catalog. Deleting or unpublishing a source removes it from the derived list. Stable source IDs preserve exclusion/order settings across source reordering. Sources without explicit IDs use a deterministic identity based on source and business name; renaming such a business creates a new identity that should be reviewed for exclusion/order.

The adapter projects only public names, descriptions, URLs, photos, phones, email, and location. Source editor labels are returned only by the authenticated admin endpoint. Private property billing, client records, and source author metadata are not projected.

## Original St. John Links additions

The November 30, 2026 refresh checked the seven original directory pages against the current shared catalog. It found 128 candidates, skipped 56 already represented by shared content, and retained 72 Links-only records: 65 selected for display and seven left as drafts for destination review. The Information scrape preserves all 36 records under the source page's seven plain-text sections, including phone-only medical, public-service, pharmacy, and postal records that a link-only scrape would omit. Four church records whose legacy URLs lead to unrelated organizations are retained as local phone listings without those external URLs. Wedding vendors, three scuba operators, additional dining businesses, island information resources, and transport contacts fill the gaps without copying the House Rentals catalog. Obsolete Low Key Watersports and known rental-property links were corrected to verified/current destinations. Unrelated sponsors, navigation, image links, and copied prices/schedules were omitted. HTTP success confirms reachability, not whether a business remains open; blocked requests are recorded in the audit.

Initial records live in `functions/src/linksImportedEntries.json`; source URLs, checks, omissions, and review reasons are recorded in `reference/stjohnlinks/2026-10-28/scrape-report.json`. The editor shows held-record notes, and those entries remain unchecked. No live Firestore import or publication was performed.

When draft/published Links-only fields have never been saved, the API uses this initial dataset in memory. Loading it never writes Firestore. Existing saved lists/settings take precedence; an explicitly published empty list stays empty. The development-only read preview uses the same initial records. Saving a first draft does not alter the visible initial list; publishing applies the edited list normally. Imported records that later become shared are suppressed in favor of the shared version, even if that shared entry has been excluded, so exclusions cannot be bypassed by an imported duplicate. Manually added entries are not silently merged.

`node scripts/scrape-stjohnlinks.mjs` prints a comparison without saving. `--check-links --write` rechecks outbound destinations and replaces the local initial-import artifact and audit report; run writing mode only when that scrape/import operation has been authorized. It never uses admin credentials or writes Firestore. Re-scraping does not overwrite saved live directory settings or entries.

## Editor and publication

The existing CMS selector has a **St. John Links** section. The new site's `/admin` uses the same editor and existing Google sign-in/allowed administrators. Both sites intentionally share administrators; this is not a separate-owner tenant system.

The editor provides one ordered list per category. Shared records remain read-only except for inclusion and order; Links-only records are editable inline. The add action opens a new inline record for the selected category. Information subcategories are stored with the Information category configuration: the editor can select or create a subcategory and add links directly inside it. Empty subcategories persist in drafts but are omitted from the public page until they contain published records. Excluding a shared business affects Links only and never edits the source CMS.

Category and directory edits write only `cmsSites/stjohnlinks/content/directory`. Explicit Links image uploads also write the reserved storage folder and existing media library/folder metadata collections. The existing deny-all client rules protect it; requests use Cloud Functions with `requireAdminUser`. Source collections are read-only to this feature.

`GET /api/sites/stjohnlinks/directory` returns the current published shared catalog, filtered by published exclusions, combined with published Links-only entries in published display order. No source labels appear to visitors.

Authenticated `GET /api/admin/sites/stjohnlinks/directory` returns draft Links-only entries, current published shared records, draft settings, and revision. `PUT` accepts `entries`, `categories`, `settings: { excludedSharedIds, order }`, `revision`, and `publish`. A Firestore transaction rejects stale revisions with 409. Saving a draft leaves published entries/settings untouched. Publishing atomically promotes the previously saved entries, categories, visibility, exclusions, and order. Publish requests contain only `revision` and `publish: true`; requests that include content are rejected, and stale revisions cannot publish. Source records are not persisted in the Links document. Older callers omitting settings or categories preserve the current draft values rather than clearing them.

Each category has a stable ID, editable navigation name, visibility, homepage column, color, and directory layout. The category page header always uses the homepage card image, title, and subtitle. Existing built-in photos remain available as defaults. New visible categories require a media-library card image before publishing. Existing categories cannot be deleted: hiding preserves their links and settings. Hidden categories and their entries are removed from the public API, home grid, and menu; direct fragment links to a hidden category return to the directory. The frontend waits for published configuration before showing categories.

The Links editor uses the same `AdminMediaManager` picker and authenticated `/api/admin/media/library` library as House Rentals. Category and listing images may reference expected-bucket Firebase Storage objects under `media/`, including shared House Rentals images. Selecting an image updates only the local draft until the user saves. Existing Links-only media endpoints remain available for older clients; the shared library retains its existing folder and authentication boundaries.

General media routes exclude Links records/folders and reject cross-scope creation, uploads, moves, deletion, conversion, and usage inspection. Generic page, property, charter, shell, and social content validation rejects pasted Links-folder URLs, including encoded references. Links image fields accept HTTPS URLs in the expected Firebase bucket under the media object prefix. Shared source photos continue to display from their source catalog without making the source library available in the Links picker. These are editor/API boundaries using the same administrators; published photos remain publicly readable for website visitors. Direct Firestore and Storage client writes remain denied by existing rules.

No seed, import, copy, recovery mutation, or automatic write is performed when loading either site.

## Public experience

The home page initially contains nine illustrated category cards, with additional cards and visibility controlled by the CMS, not a second copy of every business. Cards animate into category pages with the same banner dimensions as the homepage. A 900 ms element animation opens a card; page-to-page navigation crossfades matching header bounds in 450 ms. Reduced motion uses immediate navigation. Home, browser history, Escape, reloadable fragment routes, scroll restoration, keyboard focus, and safe interruption are supported.

Navigation labels match the home cards and use their header colors. Category pages have distinct newspaper directory layouts: car-rental website previews and phone strips, wide charter/rental photos, compact wedding cards, compact dining/location layouts, categorized Information lists, real-estate portraits, and horizontal ferry cards. Information section headings are plain text; the resources beneath them link directly to their stored destinations. Category pages use the original responsive grid with consistent card sizing within each category and 8 px gutters (6 px on mobile). Random sizing and masonry packing are removed. All follow the same resolved ordering; visitors never see shared/added grouping. Telephone and email links remain separate accessible actions. Website previews use the same WordPress mshots service as the rental site's car-rental page; generating placeholders and failures fall back to a compact title/location tile.

The former “Open the category guide” link is removed. Category pages render directory entries directly, and entries link to their stored websites or source detail pages. Full legacy St. John Links prose is not imported. Privacy Policy still links to the original site; migrate its content and any required old URL redirects before domain cutover.

## Firebase release

The dedicated `stjohnlinks` Hosting site is provisioned in the `st-john-house-rentals` Firebase project and is available at `https://stjohnlinks.web.app`.

1. Provision a separate Firebase Hosting site in the existing project; bind it with `firebase target:apply hosting stjohnlinks YOUR_ACTUAL_HOSTING_SITE_ID`. Never use the rental hosting site ID for this target.
2. Add the new hosting domains to Firebase Authentication's authorized domains.
3. Run the existing Functions release gate (`npm run check:editor-release`), Links tests, browser tests, and both frontend builds. Deploy the updated shared API with `npm run deploy:functions` only after release checks pass. No content seeding is required for shared records.
4. Deploy the Links frontend with `firebase deploy --config firebase.stjohnlinks.json --only hosting`.
5. Review the new Firebase URL. Any actual save/publish of Links settings or entries is a separate explicitly authorized data operation through the UI.
6. Finish privacy/legacy URL handling, canonical metadata, sitemap, robots, and domain configuration before DNS cutover.

The root `npm run deploy` still deploys the rental frontend. Existing backup/recovery tools have not been extended to `cmsSites`; confirm backup coverage before storing production Links-only content/settings.

### Category colors

The Links editor exposes native Heading color and Background color controls for each category, with immediate homepage previews and Reset colors to restore the reference palette. The optional `backgroundColor` category field accepts a six-digit hex color, is validated by Functions, and follows the existing draft/publish boundaries. Deploy the updated Functions code before saving background colors against a deployed API.


The Links tab uses the shared admin command bar: category selection appears beside the section selector, and View on site, Publish directory, Save draft, and draft status appear in the header alongside Sign out. The editor portals its controls into header slots so actions operate on the current local draft.

Directory links to House Rentals property pages reuse the matching published vacation-rental photo when no image has been selected explicitly. Matching uses the House Rentals hostname and property path; category placement and link destinations stay unchanged. This applies to wedding venues as well as other categories and requires no CMS data writes. The public client also resolves images from the published directory response for compatibility with the currently deployed API.


Adding a category opens a named dialog with a required category name, a required Page type choice using nine descriptive layout names, and a live example preview. The chosen `listingLayout` applies to every listing inside the category, independently of its homepage `layout`. Older categories without `listingLayout` retain their current layout. Example images are illustrative and are not copied into the new draft. Cancel leaves the directory unchanged; the Page type selector can change listing presentation later, while the homepage card retains its existing template.


Each homepage card in the Links editor has a Hide card / Show card action, synchronized with the category visibility checkbox. Hiding remains a draft change until publishing; published hidden categories lose their homepage card, navigation link, and public listings while retaining their editable content.


The Links header includes Reset (Discard changes), shown only for unsaved edits. After confirmation it restores the in-memory snapshot from the last successful load, save, or publication, including category settings, new categories, links, visibility, and order. It makes no API request or data write. Cancelling keeps all edits, and a discarded new category returns selection to an existing category.

Listing presentation styles live in `src/stjohnlinks/directoryCards.css`, shared by the public directory and the new-category layout preview so the preview uses the same card templates.


Links save/publish controls follow the Properties editor: Reset and Save draft appear only while local edits differ from the saved snapshot; Saving... and Publishing... show the active operation and disable duplicate actions. Publish draft appears only when saved content differs from the published version and is disabled while local edits exist. Saving never publishes. Publication uses only the saved revision, with no confirmation dialog or implicit save. The API returns `publication.hasUnpublishedChanges`; Draft saved / Live version current reflect that server state. Failed operations preserve the draft and remain retryable.

Revision conflicts expose Load latest version, which reads the latest saved draft without writing content; unsaved edits remain in place until that action is chosen. Save/publish feedback uses the shared admin feedback styling above the editor.


New categories require an explicit Page type instead of defaulting to Information. Page types are Large Photo Cards, Photo Card Grid, Photo & Details Side by Side, Compact Photo Cards, Filterable List, Grouped Resource List, Contact Cards, Compact Side-by-Side Cards, and Square Photo Cards. These labels retain the existing `listingLayout` IDs for compatibility. Only Grouped Resource List exposes Resource group / + Group controls. Existing categories can change Page type without renaming their category or changing their homepage card layout.


The Links settings toolbar exposes Page type without a Homepage layout selector. Homepage card templates remain stored and preserved. The shared admin return button is a compact text-only Back action.


Assigned directory images use contain sizing inside each page type?s image frame, preserving complete book covers, artwork, and photos without cropping. Generated website previews keep their existing sizing.
