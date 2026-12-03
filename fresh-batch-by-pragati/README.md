# The Fresh Batch by Pragati

Website for **The Fresh Batch by Pragati**: bakery, salads and beverages. It includes a menu with a shopping cart, WhatsApp pre-orders and a staff-stamped **Rewards Club** with real customer accounts.

- **Frontend:** plain HTML, CSS and JavaScript, bundled with [Vite](https://vite.dev). No UI framework.
- **Backend:** one small Rewards API on Netlify Server (`netlify/server/index.mts`).
- **Database:** Netlify Database (managed Postgres), with SQL migrations in the repo.
- **Accounts:** Netlify Identity (sign up, email confirmation, sign in, password reset, staff roles).
- **Hosting:** Netlify, deployed automatically from GitHub. Target domain: **https://thefreshbatchbypragati.com**.

**Documentation**

| Document | Contents |
| --- | --- |
| [docs/FEATURES.md](docs/FEATURES.md) | Inventory of every feature, its status and how it was verified |
| [docs/KNOWN-ISSUES.md](docs/KNOWN-ISSUES.md) | Missing or partial functionality, fixes made, items to check before launch |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | GitHub, Netlify build settings, Deploy Previews, custom domain, rollback |
| [docs/DATABASE.md](docs/DATABASE.md) | Full schema, setup, sample data, backup and restoration |
| [docs/TESTING.md](docs/TESTING.md) | Automated tests and latest results |
| [DEPLOY-CHECKLIST.txt](DEPLOY-CHECKLIST.txt) | Go-live checklist |

---

## Contents

1. [Pages and features](#pages-and-features)
2. [Technology stack and architecture](#technology-stack-and-architecture)
3. [Project structure](#project-structure)
4. [Requirements](#requirements)
5. [Installation](#installation)
6. [Configuration and environment variables](#configuration-and-environment-variables)
7. [Database setup](#database-setup)
8. [Local development and testing](#local-development-and-testing)
9. [Deploying with GitHub and Netlify](#deploying-with-github-and-netlify)
10. [Staff access (Rewards Club admin)](#staff-access-rewards-club-admin)
11. [Testing checklist after a deploy](#testing-checklist-after-a-deploy)
12. [Editing content](#editing-content)
13. [Troubleshooting](#troubleshooting)

---

## Pages and features

| URL | Page | What it does |
| --- | --- | --- |
| `/` | Home | Hero, brand promises, menu, Rewards Club, Our Story and Contact on one page |
| `/menu` | Our Menu | Product list with category filters (Bakery, Salads, Beverages) and add-to-cart |
| `/rewards` | Rewards Club | Join, sign in, member code, live 6-stamp card, history, password reset |
| `/our-story` | Our Story | Brand story and promises |
| `/contact` | Contact | Phone, email, Instagram and WhatsApp pre-order |
| `/admin` | Staff dashboard | Staff find members, add stamps, redeem rewards and remove mistaken stamps (not indexed by search engines) |
| anything else | 404 | Friendly "page not found" with links back |

Every URL works when typed in directly, shared or refreshed, with or without a trailing slash (`/rewards` and `/rewards/`). These old addresses redirect permanently: `/about` and `/story` go to `/our-story`, `/rewards-club` goes to `/rewards`, and `/order` goes to `/menu`.

**Shopping cart and WhatsApp ordering.** The cart is on every page and stays filled as visitors move between pages. It is saved in their browser. "Send pre-order on WhatsApp" opens a pre-filled message to **+91 7709553595** with the items, quantities and estimated total. There's no online payment: price, availability and pickup or delivery are confirmed on WhatsApp.

**Rewards Club (stamps).** A customer joins with their name, WhatsApp number, email and password, then confirms their email. They get a member code (for example `FB-7K3Q9P`) and a 6-stamp card. At the counter, staff find them on `/admin`, enter the bill amount and confirm the purchase qualifies, and a stamp is added. At 6 stamps, staff redeem the reward and a new card starts. The card shows active stamps, lifetime stamps earned, rewards redeemed and recent activity.

Rules enforced on the server, never in the browser:

- Only signed-in users with the `admin` or `staff` role can add, redeem or remove stamps. Customers can only read their own card.
- Staff can't stamp or redeem their own card.
- A card holds at most 6 active stamps, and a reward can only be redeemed at 6.
- A bill reference can earn only one stamp. A second stamp within 60 seconds needs confirmation, which prevents double taps.
- Optional minimum bill: set `REWARDS_MIN_PURCHASE` (see below).
- Removing a stamp requires a reason. Removed and redeemed stamps stay in the history for auditing.
- Each WhatsApp number can belong to only one account.
- State-changing API requests from other websites are refused.

---

## Technology stack and architecture

| Layer | Technology |
| --- | --- |
| Pages | Static multi-page HTML (7 pages) with shared partials, bundled by **Vite 8** |
| Styling | One stylesheet, `styles.css`; system fonts, no font files |
| Browser code | Plain ES modules: `src/main.js`, `src/auth.js`, `src/admin.js` |
| Accounts | **Netlify Identity**, through `@netlify/identity` |
| API | **Netlify Server** (`@netlify/server`), one handler for `/api/*` in TypeScript |
| Database | **Netlify Database** (Postgres) through `@netlify/database` and `pg`; plain SQL migrations |
| Hosting and CDN | Netlify (`netlify.toml`: build, redirects, headers) |
| CI | GitHub Actions |
| Runtime | Node.js 24 |

```
 Browser ──────────────► Netlify CDN ── static pages, CSS, JS, images (dist/)
   │  cart in localStorage      │
   │  WhatsApp pre-order ───────┼──► wa.me (opens WhatsApp; nothing stored)
   │                            │
   ├─ sign up / sign in ───────►│ Netlify Identity (accounts, roles, emails)
   │                            │
   └─ /api/* (+ Identity token) ► Netlify Server: netlify/server/index.mts
                                   ├─ verifies the token with Identity, checks roles
                                   └─ Netlify Database (Postgres)
                                        reward_members · reward_stamps · reward_redemptions
```

The menu, cart and WhatsApp ordering run entirely in the browser. Only the Rewards Club uses the API and database. See [docs/FEATURES.md](docs/FEATURES.md) for the full list.

---

## Project structure

```
├── index.html                  Home page
├── menu/index.html             /menu
├── rewards/index.html          /rewards
├── our-story/index.html        /our-story
├── contact/index.html          /contact
├── admin.html                  /admin (staff dashboard)
├── 404.html                    Not-found page
├── partials/                   Shared HTML, inserted into every page at build time
│   ├── header.html, footer.html, cart.html
│   └── sections/               hero, promise, menu, rewards, story, contact, not-found
├── styles.css                  All styling
├── assets/                     Original logo and brand images
├── src/
│   ├── main.js                 Menu, cart, WhatsApp order, customer Rewards card
│   ├── admin.js                Staff dashboard
│   └── auth.js                 Netlify Identity helpers, email-link handling, API client
├── netlify/
│   ├── server/index.mts        Rewards API (/api/*) on Netlify Server
│   └── database/migrations/    SQL migrations, applied automatically by Netlify
├── database/
│   ├── schema.sql              Full schema in one file (reference / plain Postgres)
│   └── seed.sql                Fictional sample data (local / demo only)
├── tests/
│   ├── smoke.mjs               HTTP tests: pages, assets, API access rules
│   └── rewards-flow.mjs        End-to-end Rewards Club rules (stand-in Identity)
├── docs/                       Features, known issues, deployment, database, testing
├── scripts/
│   ├── check.mjs               Repository validation (npm run check)
│   └── package-source.mjs      Builds the source ZIP (npm run package)
├── .github/workflows/ci.yml    GitHub Actions: check, build, check build
├── netlify.toml                Build, redirects and headers
├── vite.config.js              Page list and the HTML include step
├── package.json / package-lock.json
├── .nvmrc                      Node version (24)
├── .env.example                Every environment variable name, placeholders only
├── DEPLOY-CHECKLIST.txt        Go-live checklist
└── fresh-batch-by-pragati-complete-source.zip   Packaged source snapshot (npm run package)
```

**Shared HTML.** Pages contain markers such as `<!-- @include header -->`. A small step in `vite.config.js` replaces each marker with the matching file from `partials/`, both in development and in the build. Edit the header, footer, cart or a section once, and every page that uses it updates. The nav link for the current page is highlighted automatically, using the `data-page` attribute on `<body>`.

**Adding a page:** create `new-page/index.html`, copying an existing page, with `<body data-page="new-page">`. Add it to `pages` in `vite.config.js`, and optionally add a nav link with `data-page="new-page"` in `partials/header.html`.

---

## Requirements

- **Node.js 24** (see `.nvmrc`; with nvm run `nvm use`) and npm.
- **Netlify CLI** for local development with the API and database: `npm install -g netlify-cli`.
- A **Netlify account** and a **GitHub account** for deployment.

---

## Installation

From GitHub, or from the source ZIP (`unzip fresh-batch-by-pragati-complete-source.zip && cd fresh-batch-by-pragati`):

```bash
git clone https://github.com/<your-account>/<your-repo>.git
cd <your-repo>
npm ci            # installs the exact versions from package-lock.json
npm run check     # validates pages, links, assets, migrations and config
```

Dependencies:

| Package | Purpose |
| --- | --- |
| `@netlify/identity` | Customer and staff accounts in the browser |
| `@netlify/database` | Postgres access from the Rewards API |
| `@netlify/server` | Rewards API runtime and types |
| `vite` (dev) | Development server and production build |

---

## Configuration and environment variables

Copy `.env.example` to `.env` for local development. `.env` is git-ignored, so never commit real values. On Netlify, set variables in the project's environment variables instead: open Manage and search for 'Environment variables'.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `REWARDS_MIN_PURCHASE` | No | `0` | Minimum bill in ₹ for a purchase to earn a stamp. `0` means any paid purchase qualifies. Redeploy after changing it. |
| `REWARDS_TEST_IDENTITY_URL` | No | – | Local automated tests only (`npm run test:flow`). Ignored on Netlify. |

Nothing else is needed. There are no third-party API keys. Netlify provides these automatically:

- **Database connection.** Netlify Database supplies the connection to the API, so there is no connection string to set.
- **Site URL** (`URL`, `DEPLOY_PRIME_URL`). This is used to verify Identity sign-ins and to block requests from other sites.
- **Node version.** This is set to 24 in `netlify.toml`.

Build settings are all in `netlify.toml`, so you don't need to enter them in the Netlify UI:

- Build command: `npm run build`
- Publish directory: `dist`
- API: `netlify/server/index.mts`, served at `/api/*`
- Database migrations: `netlify/database/migrations/`

---

## Database setup

The Rewards Club uses three tables:

| Table | Holds |
| --- | --- |
| `reward_members` | One row per customer account: Identity user, name, unique WhatsApp number, unique member code |
| `reward_stamps` | Stamp ledger: bill amount, bill reference, staff member, and whether it was redeemed or removed (and why) |
| `reward_redemptions` | Each reward handed over, and by whom |

**On Netlify there is nothing to run by hand.** Netlify Database is provisioned for the project, and the migrations in `netlify/database/migrations/` are applied automatically:

- **Production deploys:** pending migrations run just before the deploy is published. If one fails, the deploy isn't published.
- **Deploy Previews** (pull requests and branch deploys): each preview gets its own isolated copy of the production data, and migrations run there first. Production isn't touched until the change is merged.
- **Local (`netlify dev`):** a separate local database is used. If its tables are missing, run `netlify db migrations apply` once.
- **Sample data** for local work or demos: `database/seed.sql` (never on production). Backup, restore and the full schema are in [docs/DATABASE.md](docs/DATABASE.md).

**Changing the schema later:**

1. Add a **new** file with a later number, for example `netlify/database/migrations/20270115090000_add-member-birthday.sql`:
   ```sql
   ALTER TABLE reward_members ADD COLUMN birthday DATE;
   ```
2. Update `database/schema.sql` to match, including its `Current as of migration:` line. `npm run check` fails if you forget.
3. Push a branch, open a pull request, check the Deploy Preview, then merge.

> Never edit, rename or delete a migration that has already been deployed. The deploy fails if the applied history doesn't match the files. To fix a mistake, add a new migration that corrects it.

**Plain PostgreSQL (optional).** `database/schema.sql` creates the full schema in one step and is safe to re-run: `psql "$DATABASE_URL" -f database/schema.sql`. The API itself is written for Netlify Database and Netlify Identity and runs on Netlify.

---

## Local development and testing

```bash
netlify login         # once
netlify link          # once: connect this folder to your Netlify project
netlify dev           # starts the Rewards API (port 8889), a local database and Vite (port 5173)
```

Open **http://localhost:5173** (not 8889: locally, the API server answers every path on 8889). Every page works there (`/menu`, `/rewards`, `/our-story`, `/contact`, `/admin`), and `/api` requests are forwarded to the local API. Changes to HTML, CSS, JS and partials reload automatically.

Other commands:

| Command | What it does |
| --- | --- |
| `npm run check` | Validates pages, internal links, assets, duplicate ids, JS syntax, migrations, schema snapshot and config |
| `npm run build` | Production build into `dist/` (same as Netlify) |
| `npm run check -- --dist` | Also validates the built pages in `dist/` |
| `npm run preview` | Serves `dist/` locally to inspect the production build (no API) |
| `npm run test:local` | HTTP smoke tests against `netlify dev`: pages, assets, API access rules |
| `npm run test:smoke -- --url <URL>` | The same against a Deploy Preview or the live site, plus redirects and the 404 page |
| `npm run test:flow` | 45 end-to-end Rewards Club checks with a stand-in Identity (start with `REWARDS_TEST_IDENTITY_URL=http://localhost:9999 netlify dev`) |
| `npm run package` | Rebuilds `fresh-batch-by-pragati-complete-source.zip` (no `node_modules`, `dist`, `.env` or local data) |

What you can and can't test locally:

- ✅ Pages, menu filters, cart, WhatsApp message, and the Rewards join and sign-in forms.
- ✅ The Rewards API rules (`/api/rewards/config` returns the settings, and protected routes return 401 or 403 without sign-in).
- ✅ The full Rewards Club rules (join, stamp, redeem, remove, roles), using `npm run test:flow` with a stand-in Identity.
- ⚠️ **Netlify Identity doesn't run locally**, so real sign-up emails, sign-in in the browser and the staff dashboard UI need a Deploy Preview or the live site. Use a Deploy Preview for the full journey (see below). Details: [docs/TESTING.md](docs/TESTING.md).

---

## Deploying with GitHub and Netlify

Full guide, including the **custom domain `thefreshbatchbypragati.com`** (DNS records, HTTPS, primary domain) and rollback: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The short version:

### 1. Push to GitHub

```bash
git init                                  # skip if already a git repo
git add .
git commit -m "The Fresh Batch website"
git branch -M main
git remote add origin https://github.com/<your-account>/<your-repo>.git
git push -u origin main
```

`node_modules/`, `dist/`, `.env` and local Netlify files are excluded by `.gitignore`. GitHub Actions (`.github/workflows/ci.yml`) runs on every push and pull request: it installs dependencies, validates the source, builds the site and validates the build. A red ❌ on a pull request means something is broken.

### 2. Connect the repository to Netlify

- **Existing Netlify project (recommended).** This keeps your current customers, stamps, Identity users and staff roles. In Netlify, open Manage and search for 'Repository', then link the GitHub repository and choose the `main` branch.
- **New Netlify project.** Add a new project and import from GitHub. Netlify reads `netlify.toml`, creates a new database and its tables on the first deploy, and builds the site. Then enable Identity (open Manage and search for 'Identity') and invite staff again. Data from another project isn't copied.

### 3. Review before production: use Deploy Previews

Production is the `main` branch. To review changes before they go live:

1. Work on a branch (`git checkout -b update-menu`), commit and push.
2. Open a pull request on GitHub. Netlify builds a **Deploy Preview** with its own copy of the database and comments the preview link on the pull request.
3. Test on the preview (see the checklist below).
4. When approved, merge into `main`. Netlify then deploys to production, applying any new migrations first.

To stop `main` from going live automatically, use locked deploys: open Manage and search for 'Lock deploys'. You then publish an approved deploy manually.

---

## Staff access (Rewards Club admin)

1. In Netlify, open Manage and search for 'Identity'. Make sure Identity is enabled.
2. Invite the owner's email. They open the invite email, which brings them to the website to set a password.
3. In Identity, open that user and add the role **`admin`**. For counter staff, invite them and add the role **`staff`**.
4. Staff sign in at `https://<your-site>/admin`. If they were signed in before the role was added, they need to sign out and back in.

New customers must confirm their email. Netlify Identity limits confirmation emails to one per 15 minutes and three per day for each address.

---

## Testing checklist after a deploy

Do this on a Deploy Preview before merging, or on the live site after the first deploy:

- [ ] `/`, `/menu`, `/rewards`, `/our-story`, `/contact` load directly in a new tab, and refreshing works.
- [ ] `/about` goes to Our Story, and a made-up URL shows the 404 page.
- [ ] Menu filters work. Add items, change quantities and check the estimated total.
- [ ] Move to another page: the cart still has the items.
- [ ] "Send pre-order on WhatsApp" opens WhatsApp with the items and total (test on a phone).
- [ ] Rewards: sign up as a test customer, confirm the email, and check the member code and empty card.
- [ ] Staff: sign in at `/admin`, find the customer, add a stamp, and check it shows on the customer's card.
- [ ] Staff: complete 6 stamps, redeem, and check a new card starts.
- [ ] A customer account (no role) is refused on `/admin`.
- [ ] Desktop and mobile layouts, including the mobile menu button.

---

## Editing content

- **Menu items and prices:** the `products` array at the top of `src/main.js` (`id`, `name`, `category`, `price`, `icon`, `desc`). The prices are starter examples, so replace them with your live prices.
- **WhatsApp number:** `PHONE` in `src/main.js`, and the links in `partials/sections/contact.html`.
- **Text on pages:** the files in `partials/sections/`.
- **Header, footer, cart:** `partials/header.html`, `partials/footer.html`, `partials/cart.html`.
- **Colours and layout:** `styles.css` (the brand colours are CSS variables at the top).

Brand details: The Fresh Batch by Pragati · "Freshness in every bite. Happiness in every sip." · Bakery · Salads · Beverages · +91 7709553595 · thefreshbatch.bypragati@gmail.com · Instagram @thefreshbatchbypragati

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "Sign-in is not available right now" | Identity isn't enabled on the Netlify project. Open Manage and search for 'Identity'. |
| Staff member sees "not authorised" on `/admin` | Add the `admin` or `staff` role to their Identity user, then have them sign out and back in. |
| Confirmation email not arriving | Check spam. Identity sends at most one email per 15 minutes per address. |
| Deploy fails at "database migrations" | A migration has an SQL error, or an already-applied migration was edited. Restore the original file and add a new corrective migration. |
| `npm run check` fails | Read the listed problems: usually a broken link, missing partial or an out-of-date `database/schema.sql`. |
| Pages show the home page or 404 locally | Open http://localhost:5173 (the Vite URL), not port 8888 or 8889. |
| Locally the API logs `relation "reward_members" does not exist` | The local database is empty: run `netlify db migrations apply`. |
| Custom domain shows a certificate warning | DNS hasn't finished updating; Netlify issues the certificate once it resolves. See docs/DEPLOYMENT.md. |
