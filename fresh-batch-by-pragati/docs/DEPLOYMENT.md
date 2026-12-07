# Deployment: GitHub, Cloudflare Pages, Supabase and GoDaddy

## Target setup

- GitHub repo: \`pragatitomar2703-glitch/freshbatchbypragati\`
- Cloudflare Pages root directory: \`fresh-batch-by-pragati\`
- Build command: \`npm run build\`
- Build output directory: \`dist\`
- Node.js: 24
- Authentication and Rewards API: Supabase project \`ursihctbpueggdbewjdh\`
- Domain: \`thefreshbatchbypragati.com\` (GoDaddy)

## Connect Cloudflare Pages

1. Open Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Select repository \`freshbatchbypragati\`.
3. Set production branch to \`supabase-migration\` for initial testing.
4. Set root directory to \`fresh-batch-by-pragati\`.
5. Set build command to \`npm run build\`, output directory to \`dist\`, and Node.js to 24.
6. Add these build variables (both are public browser values):
   - \`VITE_SUPABASE_URL=https://ursihctbpueggdbewjdh.supabase.co\`
   - \`VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_SQqcuGw0HyGXKU_UJAbadw_3HmHAeAE\`
7. Deploy. Keep the live GoDaddy DNS and Netlify project unchanged while testing.

## Configure Supabase Auth

In Supabase Dashboard → Authentication → URL Configuration:
- Site URL: \`https://thefreshbatchbypragati.com\`.
- Add Redirect URLs:
  - \`https://thefreshbatchbypragati.com/**\`
  - \`https://www.thefreshbatchbypragati.com/**\`
  - the exact Cloudflare Pages production hostname and the preview hostname used for testing.
  - \`http://localhost:5173/**\` only for local development.

In Authentication → Providers → Email:
- Enable email sign-ups.
- Keep email confirmation enabled for production.
- Configure custom SMTP before launch; default Supabase email sending is restricted and not intended for a public customer programme.
- Review confirmation and password recovery templates to ensure their redirects return users to \`/rewards\`.

## Create owner/staff access

Create the owner's user through the Rewards page after the preview is deployed. The API reads staff roles only from Supabase Auth \`app_metadata.roles\` (not editable customer metadata). Assign \`admin\` using a trusted Supabase admin interface/server-side operation. Never expose service-role or secret keys in browser code, Vite variables, GitHub or chat.

## Test the preview

- Home, menu, story, contact, redirects, 404 and admin pages load.
- Cart quantity and total work; WhatsApp message contains selected items.
- Create a test customer; confirm email; sign out/in; reset password.
- Profile save creates a member code and empty six-stamp card.
- A customer cannot access staff-only routes.
- After owner role is assigned, test member search, add stamp, repeat guard, unique bill reference, six-stamp redemption, and void-with-reason.
- Check browser console/network for errors. Browser requests must no longer depend on Netlify Identity or \`/api/*\`.
- Use test accounts and test data only; do not create fake records for real customers.

## Switch the domain

Only after all tests pass:
1. Add \`thefreshbatchbypragati.com\` and \`www\` as Cloudflare Pages custom domains.
2. Follow Cloudflare's exact DNS instructions. In GoDaddy, change only the website records Cloudflare specifies; do not alter MX/email records.
3. Wait for HTTPS and retest the custom domain, auth callbacks, Rewards Club and WhatsApp ordering.
4. Keep Netlify live during DNS propagation and the rollback window.

## When Netlify can be removed

Disconnect Netlify only after the custom domain is serving Cloudflare Pages with HTTPS, customer sign-up/sign-in/email confirmation/password recovery pass, owner/staff actions pass against Supabase, and no required feature depends on Netlify Identity, Netlify Server or Netlify Database.

Disable Netlify auto-deploy first. Keep the old site available for rollback. Delete the Netlify site/resources only after the new site has been stable. Do not delete the GoDaddy domain or unrelated DNS/email records.
