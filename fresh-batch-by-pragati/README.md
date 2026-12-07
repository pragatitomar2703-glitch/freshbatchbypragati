# The Fresh Batch by Pragati

A home-bakery website with a menu, browser shopping cart, WhatsApp pre-orders, customer Rewards Club and a staff dashboard.

## Architecture

- Frontend: HTML, CSS and JavaScript built with Vite.
- Hosting: GitHub Pages with GitHub Actions.
- Source control: GitHub.
- Authentication: Supabase Auth (email/password).
- Rewards API: Supabase Edge Function `rewards-api`.
- Database: Supabase Postgres with RLS-enabled Rewards Club tables.
- Domain: `thefreshbatchbypragati.com` at GoDaddy.
- Online payment is not implemented; orders are submitted through WhatsApp and confirmed manually.

## Features

- Home, menu, story and contact pages.
- Bakery, salads and beverages menu with filters.
- Browser shopping cart with quantities and estimated total.
- WhatsApp pre-order message to the bakery.
- Rewards Club registration, sign-in, member code, six-stamp card and activity history.
- Staff dashboard for member search, stamp issue, reward redemption and audited stamp removal.

## Build

The app lives in `fresh-batch-by-pragati/` inside this repository.

```bash
cd fresh-batch-by-pragati
npm ci
npm run check
npm run build
npm run check -- --dist
```

## Supabase

Project ref: `ursihctbpueggdbewjdh` (Singapore region). The Edge Function verifies bearer tokens with Supabase Auth and allows staff operations only when the user has server-controlled `app_metadata.roles`. Browser users have no direct access to Rewards Club tables. Only the Supabase publishable key and project URL are used in the browser; service-role/secret keys remain server-side.

## GitHub Pages deployment

Repository: `pragatitomar2703-glitch/freshbatchbypragati`.

GitHub Pages must be enabled in repository **Settings → Pages → Build and deployment → Source → GitHub Actions**. The deployment workflow builds the app subfolder and publishes `dist/` from the `main` branch.

The repository's Pages custom domain must also be set to `thefreshbatchbypragati.com` in **Settings → Pages → Custom domain**. DNS is managed separately at GoDaddy. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

Do not remove the old Netlify site or switch GoDaddy's DNS until the GitHub Pages site, Supabase email flows and the owner/staff flows have passed the production checklist.
