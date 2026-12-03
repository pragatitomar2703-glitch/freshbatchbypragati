# Known issues and incomplete functionality

Last reviewed 2 December 2026. This report lists what's missing, what's limited and what couldn't be verified. Nothing listed here was hidden or removed: features marked "not implemented" never existed in this codebase.

## A. Issues found and fixed in this review

| # | Issue | Fix |
| --- | --- | --- |
| 1 | **Local API calls failed.** Vite forwards `/api` to port 8889, but a plain `netlify dev` listens on 8888. Rewards requests in local development went nowhere. | `netlify.toml` `[dev]` now sets `port = 8889`. |
| 2 | **Local sign-up and staff actions were refused (403).** Through the Vite dev server, the API's same-site check couldn't see the original host. | The Vite proxy now passes it on as `X-Forwarded-Host` (`xfwd: true`). Production is unaffected. |
| 3 | **The signed-in Rewards journey couldn't be tested locally**, because Netlify Identity doesn't run under `netlify dev`. | Added a local-only stand-in Identity hook (`REWARDS_TEST_IDENTITY_URL`, honoured only under `netlify dev` and only for localhost) and a 45-check end-to-end test, `npm run test:flow`. |
| 4 | The "Go to my Rewards card" button on the staff "no access" screen pointed to the old home-page anchor `/#rewards`. | Now goes to `/rewards`. |
| 5 | There were no sample data, no database restore guide and no route tests. | Added `database/seed.sql`, `docs/DATABASE.md`, `tests/smoke.mjs` and `tests/rewards-flow.mjs`. |

No business rules, prices, texts or designs were changed.

## B. Requested features that are not implemented

These need new development. They were not built in this review, because the brief was to export the existing site without redesigning it or adding to it.

| # | Feature | Today | What it would take |
| --- | --- | --- | --- |
| 1 | **Online checkout and payment** | The cart sends a WhatsApp pre-order. Price, availability and pickup or delivery are confirmed by chat. | A payment provider (for example Razorpay or Stripe), an orders table and an order API. |
| 2 | **Order storage and order management** | Orders aren't recorded anywhere on the site, only in WhatsApp chats. | An `orders` table plus a dashboard screen. This could also record WhatsApp pre-orders before the chat opens. |
| 3 | **Product, price and flavour management** | The 6 products are hard-coded in `src/main.js`, and there are no flavour or variant options. Changing the menu means editing code and redeploying. | A `products` table (with categories and flavours) plus admin screens, and loading the menu from the API. |
| 4 | **Contact and enquiry form** | The contact page has phone, email, Instagram and WhatsApp links only. | A form, for example with Netlify Forms. Form detection is currently switched off on the project, so it would need switching on. |
| 5 | **Order or enquiry notifications** | The only emails are the Identity ones (confirmation, password reset, invite). | An email provider, or notifications from Netlify Forms. |
| 6 | **Full customer management** | Staff can list, search and view members. They can't edit, merge or delete members, or export data. | Extra admin API routes and screens. |
| 7 | **Customer self-service** | A customer can't change their name or WhatsApp number after joining. The API supports it, but there's no button. They also can't delete their account. | A small "edit details" form, and a deletion request flow. |
| 8 | **Separate admin and staff permissions** | Both roles can do the same things. `admin` only changes the badge. | Decide which actions are admin-only, then check that role in the API. |

## C. Content and data to confirm before launch

- **Menu prices.** The prices in `src/main.js` (₹140 to ₹220) were flagged as starter examples in earlier work. Confirm or replace them.
- **Image file types.** All three brand images are WebP files with `.png` or `.jpg` names. Every modern browser shows them correctly, but some image editors and old email clients may not. Renaming them to `.webp` (and updating the references) would make this tidy. They weren't renamed, to avoid moving files.
- **Image sizes.** The banner is about 233 KB and the logo about 133 KB, which is fine. Optional future work: serve resized versions.

## D. Not verified in the latest session (needs a check on a Deploy Preview)

| Item | Why it wasn't verified | How to verify |
| --- | --- | --- |
| Real email sign-up, confirmation, password reset and staff invites | Netlify Identity only runs on Netlify | The checklist in README → "Testing checklist after a deploy" |
| UI clicks (menu filters, cart drawer, WhatsApp button, dashboard forms) | No browser was available in the latest session. These passed a scripted browser test in an earlier session, and the page HTML and API they use passed this time. | The same checklist, on desktop and mobile |
| Redirect aliases and the branded 404 body | Only Netlify applies them | `npm run test:smoke -- --url <deploy preview URL>` (the site's password protection must be off for that URL, or the test sees a login page) |
| Production build from a clean copy | Netlify runs the build automatically on each deploy | Netlify's deploy log, or `npm ci && npm run build` after unpacking the ZIP |
| Many simultaneous stamp requests for one card | Not load-tested. The code uses Postgres row locks (`SELECT … FOR UPDATE`), and the single-request rules passed against real Postgres. | Optional load test on a Deploy Preview |

## E. Platform and launch items (for the owner)

1. **Production is behind.** The live site still shows an earlier version, without the standalone `/menu`, `/rewards`, `/our-story` and `/contact` pages. It updates when this work is merged and published.
2. **Visibility.** Earlier reports found the project set to private (team login). Customers can't open the site until production is made public: open Manage and search for 'Visibility'.
3. **Custom domain.** `thefreshbatchbypragati.com` isn't connected yet. Follow [DEPLOYMENT.md](DEPLOYMENT.md#custom-domain-thefreshbatchbypragaticom). After the switch, customers sign in once more on the new address, because browser sessions are tied to the address.
4. **GitHub.** The project currently deploys from Netlify's built-in Git, not GitHub. Push the code and link the repository (see DEPLOYMENT.md). Link it to the existing project, so members, stamps and staff roles are kept.
5. **First admin.** Invite the owner in Identity and give them the `admin` role (README → Staff access).
6. **Local database.** If `netlify dev` starts with an empty local database, run `netlify db migrations apply` once (see DATABASE.md).
7. **No rate limiting on the API** beyond what Identity applies to sign-ins. Every write needs a staff role and is audited. If abuse is a concern, add a rate limit later.
8. **The source ZIP goes stale.** `fresh-batch-by-pragati-complete-source.zip` is a snapshot. Run `npm run package` after changes to refresh it. Deploy Previews publish it for download; production builds never do.
