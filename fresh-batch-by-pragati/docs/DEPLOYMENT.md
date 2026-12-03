# Deployment: GitHub, Netlify and the custom domain

| Setting | Value (already in `netlify.toml`; leave the dashboard fields empty or matching) |
| --- | --- |
| Base directory | *(empty: the repository root)* |
| Build command | `npm run build` |
| Publish directory | `dist` |
| Node version | 24 (`netlify.toml` and `.nvmrc`) |
| Production branch | `main` |
| API | Netlify Server, `netlify/server/index.mts`, served at `/api/*` |
| Functions directory | not used (there are no Netlify Functions) |
| Database migrations | `netlify/database/migrations/`, applied automatically on each deploy |
| Required environment variables | none. Optional: `REWARDS_MIN_PURCHASE` (see `.env.example`) |

## 1. Unpack and check the code

```bash
unzip fresh-batch-by-pragati-complete-source.zip
cd fresh-batch-by-pragati
npm ci              # exact versions from package-lock.json (Node 24)
npm run check       # repository validation
npm run build       # optional: production build into dist/
npm run check -- --dist
```

## 2. Create the GitHub repository and push

1. On github.com, choose **New repository**, for example `fresh-batch-by-pragati`. Make it **Private**, and leave README, .gitignore and licence **unticked**, so it starts empty.
2. In the unpacked folder:

```bash
git init
git add .
git commit -m "The Fresh Batch by Pragati website"
git branch -M main
git remote add origin https://github.com/YOUR-ACCOUNT/fresh-batch-by-pragati.git
git push -u origin main
```

`.gitignore` keeps `node_modules/`, `dist/`, `.env`, the local `.netlify/` folder and logs out of Git. After the push, the **Actions** tab runs the CI workflow (`.github/workflows/ci.yml`): install, check, build, check the build. It should go green.

## 3. Connect GitHub to Netlify

**Use the existing project** (`fancy-longma-8384e6`). That keeps the Rewards Club members, stamps, Identity users and staff roles.

1. Open Manage and search for 'Repository'.
2. Link the GitHub repository and choose the branch `main`.
3. Netlify reads `netlify.toml`, so don't override the build settings in the dashboard.

A **new** Netlify project would get an empty database and its own Identity users. Data isn't copied automatically; see DATABASE.md → "Moving data".

## 4. Deploy Previews, then production

1. Work on a branch, push it and open a pull request.
2. Netlify builds a **Deploy Preview**, with its own copy of the database, and links it on the pull request.
3. Check the preview using the checklist in README. Optionally run `npm run test:smoke -- --url <preview URL>`. The site's password protection must be off for that URL, or the test only sees the login page.
4. Merge into `main`. Netlify applies any new migrations, starts the new API server and then publishes.

To stop `main` publishing automatically, open Manage and search for 'Lock deploys'. You can then publish an approved deploy by hand.

**Source ZIP on previews.** Deploy Previews and branch deploys also publish `/fresh-batch-by-pragati-complete-source.zip`, so the packaged source can be downloaded from the preview. Production builds never include it (see `vite.config.js`).

## 5. Environment variables

None are required. To set the optional `REWARDS_MIN_PURCHASE`, open Manage and search for 'Environment variables', and make the variable available to Functions so the API can read it. Redeploy after changing it. Never commit real values. `.env.example` lists every name, with placeholders.

## 6. Custom domain: thefreshbatchbypragati.com

The code needs **no changes** for the new domain. Nothing hard-codes a domain. The API uses the site URL Netlify provides, which becomes the primary domain.

1. **Add the domain.** Open Manage and search for 'Domain'. Add `thefreshbatchbypragati.com` and make it the **primary domain**. Netlify adds `www.thefreshbatchbypragati.com` and redirects it to the primary domain.
2. **Point DNS at Netlify.** Choose one:
   - **Netlify DNS (simplest).** Let Netlify manage the domain, then at your domain registrar replace the nameservers with the four Netlify nameservers shown in the dashboard.
   - **Keep DNS at your registrar.** Add these records:

     | Type | Name | Value |
     | --- | --- | --- |
     | `A` | `@` (apex) | `75.2.60.5` (Netlify's load balancer; or `ALIAS`/`ANAME` to `fancy-longma-8384e6.netlify.app` if your DNS provider supports it) |
     | `CNAME` | `www` | `fancy-longma-8384e6.netlify.app` |

     Remove any older `A`, `AAAA` or `CNAME` records for `@` and `www` that point elsewhere.
3. **HTTPS.** Netlify provisions a free Let's Encrypt certificate once DNS resolves. This usually takes minutes, and DNS changes can take up to 48 hours. Then turn on **Force HTTPS** if it isn't already on.
4. **Make the site public.** If the project is still private (team login), customers will see a Netlify login page. Open Manage and search for 'Visibility', and make production public.
5. **Redeploy** once the domain is primary. The API reads the site URL at deploy time.
6. **Check** on the new domain:
   - The pages load.
   - `/api/rewards/config` returns JSON.
   - A test customer can sign up and gets a confirmation email whose link opens on `thefreshbatchbypragati.com`.
   - Staff can sign in at `/admin`.
7. **Tell customers.** Sign-in sessions are tied to the web address, so existing members sign in once more on the new domain. Their cards and stamps are unchanged. The old `*.netlify.app` address keeps working.

## 7. Rollback

Every deploy is kept. To roll back, open Manage and search for 'Deploys', then publish an earlier deploy. That also rolls back the API server. Database migrations are **not** rolled back, so roll schema changes forward with a new migration.

## 8. Go-live checklist

See `DEPLOY-CHECKLIST.txt`.
