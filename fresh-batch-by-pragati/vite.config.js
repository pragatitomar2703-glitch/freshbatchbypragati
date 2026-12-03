import { defineConfig } from "vite";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = import.meta.dirname;

// Every public page. Each folder holds an index.html so /menu, /menu/,
// /rewards, /our-story and /contact all load directly on Netlify.
const pages = {
  main: "index.html",
  menu: "menu/index.html",
  rewards: "rewards/index.html",
  story: "our-story/index.html",
  contact: "contact/index.html",
  admin: "admin.html",
  notFound: "404.html",
};

// Tiny HTML include step: `<!-- @include header -->` is replaced with
// partials/header.html at dev and build time, so the header, footer, cart
// and page sections are written once and shared by every page.
// The nav link matching <body data-page="..."> is marked as the current page.
function htmlIncludes() {
  const include = (html, depth = 0) =>
    html.replace(/<!--\s*@include\s+([\w/-]+)\s*-->/g, (_, name) => {
      if (depth > 5) throw new Error(`Include nesting too deep at "${name}"`);
      return include(readFileSync(resolve(root, "partials", `${name}.html`), "utf8"), depth + 1);
    });
  return {
    name: "fresh-batch-html-includes",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const page = html.match(/<body[^>]*\bdata-page="([^"]+)"/)?.[1];
        let out = include(html);
        if (page) out = out.replace(new RegExp(`(<a [^>]*data-page="${page}")>`), `$1 aria-current="page">`);
        return out;
      },
    },
    // Dev server only: serve /menu like /menu/ (Netlify does this in production).
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query = ""] = (req.url ?? "").split("?");
        if (/^\/[\w-]+$/.test(path) && Object.values(pages).includes(`${path.slice(1)}/index.html`)) {
          req.url = `${path}/${query ? `?${query}` : ""}`;
        }
        next();
      });
    },
    handleHotUpdate({ file, server }) {
      if (file.includes(`${resolve(root, "partials")}`)) server.ws.send({ type: "full-reload" });
    },
  };
}

// The packaged source code (`npm run package`) is published for download at
// /fresh-batch-by-pragati-complete-source.zip on Deploy Previews and branch deploys
// only. Production builds (CONTEXT=production on Netlify) never include it.
const SOURCE_ZIP = "fresh-batch-by-pragati-complete-source.zip";
function sourceZipDownload() {
  return {
    name: "fresh-batch-source-zip",
    apply: "build",
    closeBundle() {
      const zip = resolve(root, SOURCE_ZIP);
      if (process.env.CONTEXT === "production" || !existsSync(zip)) return;
      copyFileSync(zip, resolve(root, "dist", SOURCE_ZIP));
    },
  };
}

export default defineConfig({
  // Multi-page site: unknown paths are 404s, not a fallback to the home page.
  appType: "mpa",
  plugins: [htmlIncludes(), sourceZipDownload()],
  // Local development: `netlify dev` (port 8889, see [dev] in netlify.toml) runs the API;
  // open the Vite URL and /api is proxied to it. `xfwd` passes the original host on as
  // X-Forwarded-Host, so the API's same-site check accepts requests from this page.
  server: {
    proxy: { "/api": { target: "http://localhost:8889", xfwd: true } },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: Object.fromEntries(Object.entries(pages).map(([name, file]) => [name, resolve(root, file)])),
    },
  },
});
