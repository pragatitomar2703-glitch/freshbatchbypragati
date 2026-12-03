# Testing

| Command | What it tests | Needs |
| --- | --- | --- |
| `npm run check` (also `npm test`) | Static validation: every page exists and has a title and viewport tag; includes resolve; no duplicate ids; every internal link and image resolves; JS syntax; migration names; `schema.sql` matches the latest migration; `netlify.toml` build settings; no secrets, `node_modules` or `dist` committed | nothing |
| `npm run check -- --dist` | Also checks the production build in `dist/` | `npm run build` first |
| `npm run test:local` | HTTP smoke tests against local development (see below) | `netlify dev` running |
| `npm run test:smoke -- --url <URL>` | The same, plus redirect aliases and the branded 404 page, against a deployed site | a Deploy Preview or live URL that isn't password-protected |
| `npm run test:flow` | 45 end-to-end checks of the Rewards Club rules against the real API and local Postgres | `netlify dev` started with the stand-in Identity (see below) |

GitHub Actions runs `npm ci`, `npm run check`, `npm run build` and `npm run check -- --dist` on every push and pull request.

## Smoke tests (`tests/smoke.mjs`)

```bash
netlify dev                # terminal 1 (API on :8889, site on http://localhost:5173)
npm run test:local         # terminal 2
```

It checks:

- **Pages.** Every route, with and without a trailing slash, returns 200 with the right title, sections and shared header, cart and footer.
- **Errors and aliases.** Unknown URLs return 404. On a deployed site it also checks the branded 404 page and the four redirect aliases.
- **Assets.** Every image, stylesheet and script the pages reference loads.
- **API.**
  - The public config is correct and not cached.
  - Every protected route returns 401 when signed out or with an invalid token.
  - Every write route refuses cross-site requests and requests without an `Origin` (403).
  - Non-JSON requests are refused (415).
  - Unknown routes and wrong methods return 404.

The tests only read; they write nothing.

## Rewards Club end-to-end (`tests/rewards-flow.mjs`)

Netlify Identity doesn't run locally. This test starts a stand-in Identity service on port 9999 with four test users (two customers, one `staff`, one `admin`). The API is pointed at it through `REWARDS_TEST_IDENTITY_URL`. The API honours that variable only under `netlify dev`, and only for localhost addresses. On Netlify it is ignored.

```bash
REWARDS_TEST_IDENTITY_URL=http://localhost:9999 netlify dev   # terminal 1
npm run test:flow                                             # terminal 2
```

On Windows PowerShell: `$env:REWARDS_TEST_IDENTITY_URL="http://localhost:9999"; netlify dev`.

It covers:

- **Joining.** Validation; code format; phone normalisation; profile update keeps the code; one account per phone number.
- **Roles.** A customer is refused on every staff route; `staff` and `admin` are recognised.
- **Search.** By code (with or without `FB-`), phone digits, email and name; unknown member returns 404.
- **Stamping.**
  - The eligibility tick box and the bill amount are required.
  - The 60-second double-tap guard works.
  - A bill reference earns only one stamp, case-insensitive.
  - You can't redeem before 6 stamps.
- **Removing stamps.**
  - A reason is required.
  - The removal is audited.
  - A stamp can't be removed twice.
  - A removed stamp's bill reference can be reused.
- **Completing a card.**
  - The 7th stamp is refused.
  - The customer sees 6/6 and no staff details.
  - Redeeming starts a new card with the right totals.
  - Redeemed stamps can't be removed.
- **Staff's own card.** Staff can't stamp or redeem their own card; another staff member can.
- **Dashboard.** Activity feed, totals and full audit history.

It writes test rows to the **local** database only, with fresh ids each run. It refuses to run against a non-local API. If the local database has no tables, run `netlify db migrations apply` first.

## Manual checks on a Deploy Preview

The parts that need real Netlify Identity and a real browser are listed in README → "Testing checklist after a deploy".

## Latest results (2 December 2026)

| Suite | Result |
| --- | --- |
| `npm run check` (repository) | 160 passed |
| `npm run test:local` against `netlify dev` | 39 passed, 0 failed |
| `npm run test:flow` against `netlify dev` and local Postgres | 45 passed, 0 failed |
| Seed script against the migration and `schema.sql` (throwaway Postgres) | loads; re-running adds no duplicates; cleanup leaves 0 rows; refuses to run with real members present |
| Preview database schema vs. migration | identical (3 tables, 26 columns, 11 indexes) |
| Stand-in Identity hook without `REWARDS_TEST_IDENTITY_URL` | test tokens refused (401), as intended |
| Unpacked ZIP in an empty folder: `npm ci` / `npm run check` / build / `npm run check -- --dist` | 38 packages installed / 158 passed (Git-only checks skipped) / built 7 pages / 180 passed |
| ZIP contents vs. repository | byte-identical; no `node_modules`, `dist`, `.env` or local data; no credentials found |
| Source ZIP publishing | included in a `deploy-preview` build, left out of a `production` build |
