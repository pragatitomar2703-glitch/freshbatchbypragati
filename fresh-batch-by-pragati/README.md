# The Fresh Batch by Pragati

Home-bakery website with a menu, browser shopping cart, WhatsApp pre-orders, customer Rewards Club and a staff dashboard.

## Architecture

- Frontend: HTML, CSS and JavaScript bundled with Vite.
- Target hosting: Cloudflare Pages.
- Source control: GitHub.
- Authentication: Supabase Auth (email/password).
- Rewards API: Supabase Edge Function `rewards-api`.
- Database: Supabase Postgres with RLS-enabled Rewards Club tables.
- Domain: `thefreshbatchbypragati.com` (GoDaddy).
- Online payment is not implemented; pre-orders are confirmed on WhatsApp.

## Features

- Home, menu, story and contact pages.
- Menu categories, shopping cart and estimated totals.
- WhatsApp pre-order message to the bakery.
- Rewards Club registration, sign-in, member code, six-stamp card and history.
- Staff dashboard for member search, stamps, reward redemption and audited stamp removal.

## Project structure

Cloudflare Pages **root directory** is `fresh-batch-by-pragati` (not the repository root).

- `src/main.js`: menu, cart, WhatsApp order and customer Rewards UI.
- `src/admin.js`: staff dashboard.
- `src/auth.js`: Supabase Auth and Rewards API client.
- `src/supabase-config.js`: public Supabase URL and publishable key.
- `supabase/functions/rewards-api/index.ts`: deployed Supabase Edge Function source.
- `public/_redirects` and `public/_headers`: Cloudflare Pages routing and security headers.
- `docs/DEPLOYMENT.md`: setup, auth configuration, tests and cutover steps.

## Local commands

Requires Node.js 24+.

```bash
npm ci
npm run check
npm run build
npm run check -- --dist
npm run preview
```

Set the two public Supabase variables from `.env.example` in Cloudflare Pages build settings. Never put a Supabase secret/service-role key in Vite variables or browser code.

## Supabase project

Project ref: `ursihctbpueggdbewjdh` (Singapore region). The Edge Function validates user tokens through Supabase Auth. Staff/admin permissions come only from server-controlled `app_metadata.roles`. Browser users have no direct access to Rewards tables.

## Deployment

Use GitHub branch `supabase-migration` for the first Cloudflare Pages preview. Configure the Supabase Auth Site URL, allowed redirects and production email delivery. Do not remove Netlify or change the production domain until the customer and staff flows pass on the new deployment.
