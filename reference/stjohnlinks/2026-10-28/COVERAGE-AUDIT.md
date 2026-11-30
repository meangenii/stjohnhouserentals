# St. John Links coverage audit

Result: **the original scrape was not complete**. This audit was read-only. No imported entries, publication flags, shared records, exclusions, ordering, or live data were changed.

The check independently inventoried article links, image-only links, bare URLs, telephone/email actions, and homepage references across nine linked content pages, including the artist page. It compared those destinations with current published shared data and the existing initial import. Corrected rental-property and Low Key URLs were counted as covered replacements.

## Confirmed corrections needed

1. **43 Dining website destinations are missing from the public directory.** Their businesses were treated as duplicates during the original import, but the shared Dining records have no website fields. Business identity coverage did not guarantee hyperlink coverage. These should become Links-only website supplements, with shared fields taking precedence when later supplied, rather than duplicate businesses or edits to the rental CMS. Multiple destinations for the same business must be preserved where appropriate.
2. **Three omitted destinations:** Shelley Gorny Schoenherr's artist page (Information), the image-only Wedding Massages link to `massagestjohnvi.com` (Weddings), and the bare VI Bureau of Motor Vehicles driver's-license URL (Information). Destinations still need the same reachability/identity review used for the initial import before being selected for public display.
3. **One clear category error:** Ride to Lime Out Taco Boat is a transport advertisement carried over from the Dining page. It belongs under Charter Boats, where its shared record already exists. Remove the duplicate Dining entry; retain the charter record.
4. **Contact actions need reconciliation.** Thirty-five source telephone/email actions have no exact current counterpart or contain a source conflict. Some are genuinely omitted contacts; others may be older numbers superseded by shared CMS content. Do not replace newer shared contact details automatically. The source itself displays a different Cafe Roma phone number from the number in its `tel:` link; this needs verification.

The Island Hook Bracelet is present under Weddings, matching its wedding-gift role. The homepage also links to it as a general island resource. An additional Information placement is optional, not a confirmed misclassification.

## Website coverage by source page

Counts are distinct destinations within each page, not globally unique businesses.

| Live source page | Covered | Held for review | Other findings |
| --- | ---: | ---: | --- |
| Home | 0 | 0 | Artist page missing; bracelet appears under Weddings |
| Weddings | 9 | 4 | Image-only massage link missing |
| Scuba Diving | 3 | 0 | All operator website links accounted for |
| Information | 14 | 4 | Bare driver's-license URL missing |
| Charter Boats | 3 | 0 | All business website links accounted for |
| Dining | 13 | 2 | 43 website destinations missing from shared entries; boat advertisement miscategorized |
| Car Rentals | 13 | 0 | All website links accounted for |
| Ferry and Barges | 1 | 0 | Website link accounted for; phone contacts checked separately |
| Artist page | 0 | 0 | Artist email not represented |

The 10 held destinations are intentional review drafts, not accidental omissions. Navigation aliases, Privacy Policy/Disclaimer links, sister-site category navigation, image/media files, archives/video embeds, and legal advertisements were identified separately instead of being treated as business directory entries. Unlinked dive-site prose and other unlinked article text were outside this link-coverage check.

## Concrete application plan (not applied)

- Add Links-only website supplements for the identified shared Dining records, preserving their identities, exclusion toggles, and order. Keep source CMS values authoritative and avoid duplicate cards.
- Add the three omitted resources to their proposed categories, holding uncertain destinations as drafts.
- Remove the Dining boat-promotion duplicate while retaining its existing Charter Boats entry.
- Recover omitted contact fields where the source is unambiguous. Keep inconsistent/older telephone details for review instead of overwriting shared content.
- Leave the existing 10 review drafts unchecked.

Exact source URLs and per-link statuses are in [coverage-audit.json](./coverage-audit.json). The audit tool is `node scripts/audit-stjohnlinks-coverage.mjs`; it writes only this audit's JSON report and never modifies the imported dataset or Firestore. Offline extraction checks are in `node scripts/test-links-coverage.mjs`.
