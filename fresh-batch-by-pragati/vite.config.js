import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = import.meta.dirname;
const pages = {
  main: "index.html",
  menu: "menu/index.html",
  rewards: "rewards/index.html",
  story: "our-story/index.html",
  contact: "contact/index.html",
  admin: "admin/index.html",
  adminFile: "admin.html",
  aboutAlias: "about/index.html",
  storyAlias: "story/index.html",
  rewardsAlias: "rewards-club/index.html",
  orderAlias: "order/index.html",
  notFound: "404.html",
};

function htmlIncludes() {
  const include = (html, depth = 0) =>
    html.replace(/<!--\s*@include\s+([\w/-]+)\s*-->/g, (_, name) => {
      if (depth > 5) throw new Error("Include nesting too deep at \"" + name + "\"");
      return include(readFileSync(resolve(root, "partials", name + ".html"), "utf8"), depth + 1);
    });
  return {
    name: "fresh-batch-html-includes",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const page = html.match(/<body[^>]*\bdata-page="([^"]+)"/)?.[1];
        let out = include(html);
        if (page) out = out.replace(new RegExp('(<a [^>]*data-page="' + page + '")>'), '$1 aria-current="page">');
        return out;
      },
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query = ""] = (req.url ?? "").split("?");
        if (/^\/[\w-]+$/.test(path) && Object.values(pages).includes(path.slice(1) + "/index.html")) {
          req.url = path + "/" + (query ? "?" + query : "");
        }
        next();
      });
    },
    handleHotUpdate({ file, server }) {
      if (file.includes(resolve(root, "partials"))) server.ws.send({ type: "full-reload" });
    },
  };
}

export default defineConfig({
  base: "/",
  appType: "mpa",
  plugins: [htmlIncludes()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: Object.fromEntries(Object.entries(pages).map(([name, file]) => [name, resolve(root, file)])),
    },
  },
});
