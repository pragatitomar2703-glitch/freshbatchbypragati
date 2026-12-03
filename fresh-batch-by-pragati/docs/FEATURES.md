# Feature inventory

Every feature in this codebase, checked against the full list of features that was asked for. Each entry gives its status, where it lives in the code and how it was verified.

**Status key**

- ✅ **Implemented**: present in the code and verified.
- ⚠️ **Partial**: some of it exists; the gap is explained.
- ❌ **Not implemented**: not in this codebase. Nothing was removed; it never existed. See [KNOWN-ISSUES.md](KNOWN-ISSUES.md) for options.

**Verification key** (details in [TESTING.md](TESTING.md))

- **smoke**: `tests/smoke.mjs` (HTTP checks of pages, assets and API access rules)
- **flow**: `tests/rewards-flow.mjs` (end-to-end Rewards Club rules against the real API and a local Postgres, with a stand-in for Netlify Identity)
- **check**: `scripts/check.mjs` (static repository validation)
- **browser (earlier)**: a scripted headless-browser run in an earlier session. No browser was available in the latest session, so these UI interactions were not re-run then.
- **code review**: read and traced in the source, but not executed

---

## Summary against the requested feature list

| Requested feature | Status | Notes |
| --- | --- | --- |
| Customer-facing website | ✅ | Home, Our Menu, Rewards Club, Our Story, Contact and a 404 page |
| Product catalogue and categories | ✅ | 6 products in 3 categories (Bakery, Salads, Beverages), with category filters |
| Bakery product and flavour management | ❌ | No flavour or variant options, and no management screen. Products are edited in `src/main.js`. The cheesecake text says "Ask for today's flavour". |
| Shopping cart | ✅ | Add, change quantity, remove, estimated total; saved in the browser across pages and tabs |
| Checkout and order placement | ⚠️ | A WhatsApp pre-order message with the items and total. There's no online checkout or payment, and orders aren't stored. |
| Customer registration and authentication | ✅ | Rewards Club sign-up, email confirmation, sign in, sign out, password reset (Netlify Identity) |
| Admin authentication and authorization | ✅ | Staff sign in at `/admin`. The `admin` and `staff` roles are checked on the server for every staff action. |
| Admin dashboard | ✅ | Rewards Club dashboard: member search, member card, stamping, redemption, removals, activity feed, 30-day totals |
| Order management | ❌ | Orders go to WhatsApp and are not recorded, so there's nothing to manage |
| Customer management | ⚠️ | Staff can list, search and view members and their full history. They can't edit or delete members from the dashboard. |
| Product and pricing management | ❌ | No admin screen. The menu and prices are in code (`src/main.js`) and change with a redeploy. |
| Contact and enquiry functionality | ⚠️ | Contact page with phone, email, Instagram and WhatsApp links. There's no enquiry form, and no enquiries are stored. |
| Notifications and integrations | ⚠️ | Identity emails (confirmation, password reset, invite), WhatsApp deep links, an Instagram link. No order or enquiry notifications. |

---

## 1. Customer-facing website

| Feature | Status | Where | Verified |
| --- | --- | --- | --- |
| Home page with every section (hero, promises, menu, Rewards Club, story, contact) | ✅ | `index.html` + `partials/sections/*` | smoke |
| Standalone pages `/menu`, `/rewards`, `/our-story`, `/contact` | ✅ | `menu/index.html`, `rewards/index.html`, `our-story/index.html`, `contact/index.html` | smoke |
| Direct URL access, with or without a trailing slash, and on refresh | ✅ | built as `page/index.html` folders | smoke |
| Branded 404 page for unknown URLs | ✅ | `404.html`, `partials/sections/not-found.html` | smoke (status locally; branded body on Netlify) |
| Redirect aliases `/about`, `/story` → `/our-story`; `/rewards-club` → `/rewards`; `/order` → `/menu` | ✅ | `netlify.toml` | verified on Netlify Deploy Previews only (smoke against a deploy) |
| Shared header, navigation, footer and cart on every page, current page highlighted | ✅ | `partials/header.html`, `footer.html`, `cart.html`, `vite.config.js` | smoke, check |
| Mobile navigation (menu button) | ✅ | `src/main.js` (`menuToggle`), `styles.css` | browser (earlier) |
| Brand assets: logo, menu banner, thank-you card | ✅ | `assets/` (WebP images; see known issues) | smoke, check |
| SEO basics: title, description, Open Graph, theme colour on every page | ✅ | page `<head>`s | check |
| Staff pages hidden from search engines | ✅ | `admin.html` meta tag + `X-Robots-Tag` header | code review |
| Security headers (nosniff, referrer policy, permissions policy, no framing of `/admin`) | ✅ | `netlify.toml` | code review |
| Long-lived caching of fingerprinted assets | ✅ | `netlify.toml` | code review |
| Fonts | ✅ | system fonts only (Georgia, Arial, Courier New). No font files to ship. | code review |

## 2. Product catalogue and categories

| Feature | Status | Where | Verified |
| --- | --- | --- | --- |
| Product list: Cinnamon Roll ₹160, Cheesecake ₹220, Tea Cakes ₹180, Protein Salad ₹190, Smoothies & Juices ₹150, Cold Brew & Coffee ₹140 | ✅ | `products` in `src/main.js` | code review, browser (earlier) |
| Categories and filters: All, Bakery, Salads, Beverages | ✅ | `partials/sections/menu.html`, `src/main.js` | browser (earlier) |
| Product icons (emoji, no image files) | ✅ | `src/main.js` | code review |
| Flavours, variants, sizes, stock or availability | ❌ | none | not applicable |
| Managing products or prices without code | ❌ | none | not applicable |

## 3. Shopping cart and ordering

| Feature | Status | Where | Verified |
| --- | --- | --- | --- |
| Add to cart, change quantity, remove at zero | ✅ | `src/main.js` | browser (earlier) |
| Cart count in the header, estimated total in ₹ | ✅ | `src/main.js`, `partials/cart.html` | browser (earlier) |
| Cart saved in the browser (`localStorage`), kept across pages, synced across tabs; tampered data ignored | ✅ | `loadCart`/`saveCart` in `src/main.js` | browser (earlier), code review |
| "Send pre-order on WhatsApp": opens `wa.me/917709553595` with the items, quantities and total | ✅ | `src/main.js` | browser (earlier) |
| Online checkout, payment, order confirmation, order history | ❌ | none: confirmation happens on WhatsApp | not applicable |

## 4. Rewards Club: customers

| Feature | Status | Where | Verified |
| --- | --- | --- | --- |
| Sign up with name, WhatsApp number, email and password | ✅ | `src/main.js`, `@netlify/identity` | browser (earlier: form only); a real email sign-up is checked on a deploy |
| Email confirmation, password reset and invite links, handled on the site | ✅ | `processAuthCallback` in `src/auth.js` | code review; needs a deployed site |
| Links that open on a page without the card forward to `/rewards` | ✅ | end of `src/main.js` | browser (earlier) |
| Sign in, sign out, session refresh, expired-session handling | ✅ | `src/auth.js`, `src/main.js` | code review; needs a deployed site |
| Membership created automatically on first sign-in from the sign-up details | ✅ | `loadRewards` in `src/main.js`, `POST /api/rewards/me` | flow |
| Unique member code (`FB-XXXXXX`, no look-alike characters) | ✅ | `newMemberCode` in `netlify/server/index.mts` | flow |
| Phone numbers normalised (Indian format, `+91` added), one account per number | ✅ | `normalizePhone`, unique `phone` | flow |
| Live 6-stamp card, stamps to go, lifetime stamps, rewards redeemed, activity history | ✅ | `renderMember` in `src/main.js`, `GET /api/rewards/me` | flow (data), browser (earlier: card) |
| Customers never see staff emails, staff notes or removed stamps | ✅ | `memberHistory(..., false)` | flow |
| Link to the staff dashboard shown to staff | ✅ | `src/main.js` | code review |
| Customer edits name or phone after joining | ⚠️ | the API supports it (flow-tested), but there's no edit button once the card exists | flow (API) |
| Customer deletes their own account or data | ❌ | none | not applicable |

"Points" are stamps: **6 stamps = 1 reward**. There is no separate points balance.

## 5. Rewards Club: staff and admin (`/admin`)

| Feature | Status | Where | Verified |
| --- | --- | --- | --- |
| Staff sign-in, password reset, invite acceptance | ✅ | `src/admin.js`, `src/auth.js` | code review; needs a deployed site |
| Role-based access: `admin` or `staff` (both have the same permissions) | ✅ | `requireStaff` in `netlify/server/index.mts` | flow |
| "No access" screen for signed-in customers without a role | ✅ | `renderNoAccess` in `src/admin.js` | flow (API 403), code review |
| Dashboard totals: members, stamps in the last 30 days, rewards in the last 30 days | ✅ | `GET /api/admin/activity` | flow |
| Recent activity feed (last 30 stamps and redemptions, with the staff member) | ✅ | same | flow |
| Member list and search by code (with or without `FB-`), phone (4+ digits), email or name | ✅ | `GET /api/admin/members` | flow |
| Member detail with full audit history (who stamped, who removed and why) | ✅ | `GET /api/admin/members/:id` | flow |
| Add a stamp: bill amount, optional bill reference and note, eligibility tick box | ✅ | `POST /api/admin/members/:id/stamps` | flow |
| Optional minimum bill (`REWARDS_MIN_PURCHASE`) | ✅ | server + dashboard | code review (the default of 0 is flow-tested) |
| Double-tap guard: a second stamp within 60 s needs confirmation | ✅ | server `recent_stamp` + dashboard `confirm()` | flow |
| A bill reference can earn only one stamp (case-insensitive) | ✅ | partial unique index | flow |
| At most 6 active stamps; redeem only at 6; redeeming starts a new card | ✅ | `addStamp`, `redeemReward` (row-locked transactions) | flow |
| Remove a mistaken stamp, with a reason; redeemed stamps can't be removed | ✅ | `POST /api/admin/stamps/:id/void` | flow |
| Staff can't stamp or redeem their own card | ✅ | server check | flow |
| WhatsApp link to the member from the dashboard | ✅ | `src/admin.js` | code review |
| Edit or delete members, export data, manage staff from the dashboard | ❌ | staff are managed in Netlify Identity | not applicable |

## 6. Security rules (server-side)

| Rule | Verified |
| --- | --- |
| Every sign-in token is verified with the Identity service on each request; roles come from server-controlled `app_metadata` | flow, smoke (invalid tokens → 401) |
| The Identity address comes from the site URL Netlify provides, never from request headers | code review |
| Every change must be a same-site JSON request (cross-site → 403, missing Origin → 403, non-JSON → 415) | smoke |
| API responses are never cached (`no-store`) | smoke |
| All SQL is parameterised; search wildcards are escaped | code review |
| User text is HTML-escaped before it's displayed | code review |
| No secrets in the repository; `.env` is ignored | check |

## 7. Backend API (`netlify/server/index.mts`, Netlify Server, `/api/*`)

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /api/rewards/config` | anyone | `{ stampsRequired, minPurchase }` |
| `GET /api/rewards/me` | signed in | own account, membership, history |
| `POST /api/rewards/me` | signed in | create or update own membership `{ fullName, phone }` |
| `GET /api/admin/me` | staff | staff profile and roles |
| `GET /api/admin/members?q=` | staff | list (latest 20) or search members |
| `GET /api/admin/members/:id` | staff | member and full history |
| `POST /api/admin/members/:id/stamps` | staff | `{ purchaseAmount, billReference?, note?, confirmEligible: true, allowRepeat? }` |
| `POST /api/admin/members/:id/redeem` | staff | `{ rewardNote? }` |
| `POST /api/admin/stamps/:id/void` | staff | `{ reason }` |
| `GET /api/admin/activity` | staff | recent activity and 30-day totals |

There are no Netlify Functions or Edge Functions. The whole backend is this one server.

## 8. Database (Netlify Database, Postgres)

Tables `reward_members`, `reward_stamps` and `reward_redemptions`, with their constraints, indexes and relationships. See [DATABASE.md](DATABASE.md). There are no stored functions, triggers, views or sequences beyond the `SERIAL` ids.

## 9. Integrations

| Integration | Used for | Configuration |
| --- | --- | --- |
| Netlify Identity | customer and staff accounts, roles, emails | enabled on the project; no keys |
| Netlify Database | Rewards Club data | provisioned on the project; connection provided automatically |
| Netlify Server | Rewards API | `netlify/server/index.mts` |
| WhatsApp (`wa.me` links) | pre-orders, contact, messaging members | phone `917709553595` in `src/main.js` and `partials/sections/contact.html` |
| Instagram | profile link | `partials/sections/contact.html` |
| Email (`mailto:`) and phone (`tel:`) | contact | `partials/sections/contact.html` |
| GitHub Actions | CI: check, build, check the build | `.github/workflows/ci.yml` |

No payment, email-sending, analytics, CMS or other third-party API is used, so there are no API keys.

## 10. Tooling

| Tool | Command |
| --- | --- |
| Repository validation | `npm run check` / `npm run check -- --dist` |
| HTTP smoke tests | `npm run test:local` / `npm run test:smoke -- --url <deploy URL>` |
| Rewards Club end-to-end tests | `npm run test:flow` |
| Source ZIP | `npm run package` |
| Sample data | `database/seed.sql` |
