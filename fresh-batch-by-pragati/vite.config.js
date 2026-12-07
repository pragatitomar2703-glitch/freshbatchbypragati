import { defineConfig } from "vite";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = import.meta.dirname;

const pages = {
  main: "index.html",
  menu: "menu/index.html",
  rewards: "rewards/index.html",
  story: "our-story/index.html",
  contact: "contact/index.html",
  admin: "admin.html",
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
  appType: "mpa",
  plugins: [htmlIncludes(), sourceZipDownload()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: Object.fromEntries(Object.entries(pages).map(([name, file]) => [name, resolve(root, file)])),
    },
  },
});
