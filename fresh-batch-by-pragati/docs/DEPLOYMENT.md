# Production deployment: GitHub Pages, Supabase and GoDaddy

## 1. GitHub Pages

Repository: \`pragatitomar2703-glitch/freshbatchbypragati\`.

1. In GitHub, open **Settings → Pages**.
2. Under **Build and deployment → Source**, select **GitHub Actions**.
3. Save the setting.
4. Under **Custom domain**, enter \`thefreshbatchbypragati.com\` and save.
5. The workflow in \`.github/workflows/deploy-pages.yml\` builds the app from \`fresh-batch-by-pragati/\` and publishes its \`dist/\` folder. It deploys from \`main\` only.

The app must be built from its subfolder; setting the repository root as the Vite base is correct after the apex custom domain is attached. The workflow does not expose any Supabase server secret to the browser.

## 2. GoDaddy DNS

After adding the custom domain in GitHub Pages, open GoDaddy → **My Products → Domains → thefreshbatchbypragati.com → DNS → Manage DNS**.

Replace only website records that point to the old Netlify host. Do not remove MX, TXT, SPF, DKIM, DMARC or email records.

Set the apex records:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | @ | 185.199.108.153 | 1 hour |
| A | @ | 185.199.109.153 | 1 hour |
| A | @ | 185.199.110.153 | 1 hour |
| A | @ | 185.199.111.153 | 1 hour |
| CNAME | www | pragatitomar2703-glitch.github.io | 1 hour |

Remove conflicting old Netlify A/CNAME records for \`@\` and \`www\` only after GitHub Pages has accepted the custom domain and the first Pages deployment is ready. GitHub recommends setting both apex and www DNS records. DNS propagation can take time; leave the old Netlify site available for rollback.

The \`public/CNAME\` file is included in the build output, but GitHub's repository Pages setting still needs to be set explicitly.

## 3. Supabase Auth configuration

In Supabase Dashboard → Authentication → URL Configuration:
- Site URL: \`https://thefreshbatchbypragati.com\`.
- Add allowed Redirect URLs:
  - \`https://thefreshbatchbypragati.com/**\`
  - \`https://www.thefreshbatchbypragati.com/**\`
  - The GitHub Pages preview URL if it is used for testing.
  - \`http://localhost:5173/**\` only for local development.

In Authentication → Providers → Email:
- Enable email sign-ups.
- Keep email confirmation enabled.
- Configure a custom SMTP service before allowing public customer registration.
- Check the confirmation and password-recovery email templates so links return to \`/rewards\`.

The built-in Supabase email service is for testing and is restricted to pre-authorized team recipients with a low send limit; it is not suitable for public customer sign-ups.

## 4. Owner and staff access

Create the owner's account through the Rewards page after the GitHub Pages preview/production site is available. The API reads staff roles only from Supabase Auth \`app_metadata.roles\`, never customer-editable \`user_metadata\`. The owner must be assigned the \`admin\` role through trusted Supabase admin tooling. Do not put a service-role or secret key in browser code, GitHub or chat.

## 5. Post-deployment tests

- Home, menu, story, contact, admin and 404 pages render.
- Product filters work; cart totals and quantities are correct.
- WhatsApp order message contains selected products and totals.
- Customer can register, receive/confirm email, sign in and sign out.
- Profile setup creates one member record and a six-stamp card.
- Password recovery email resets a password.
- A customer cannot read or modify staff-only data.
- After owner role is configured, member search, stamp issue, duplicate bill protection, 60-second repeat confirmation, six-stamp redemption and void-with-reason all pass.
- Check browser console and network requests for errors.
- Confirm the site and all auth callbacks use the custom domain.

The Rewards tables are empty, so there is no existing customer membership data to migrate.

## 6. Remove Netlify only after a stable cutover

Netlify is safe to disconnect only when GitHub Pages serves the custom domain with HTTPS, all Supabase auth and Rewards flows pass, and the domain no longer points to Netlify. Disable Netlify auto-deploy first, retain the site during the rollback window, then delete the Netlify project/resources later. Keep the GoDaddy domain and mail-related DNS records.
