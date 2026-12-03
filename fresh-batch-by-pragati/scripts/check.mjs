// Repository health check for The Fresh Batch.
//
//   npm run check            validate the source (pages, links, assets, migrations, config)
//   npm run check -- --dist  also validate the production build in dist/ (run after `npm run build`)
//
// Exits with code 1 if anything is wrong, so CI fails before a broken deploy.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import viteConfig from "../vite.config.js";

const root = resolve(import.meta.dirname, "..");
const rel = (p) => relative(root, p) || ".";
const failures = [];
let passes = 0;
const check = (ok, message) => (ok ? passes++ : failures.push(message));

// ---------- Pages ----------
const pageFiles = Object.values(viteConfig.build.rolldownOptions.input);
for (const file of pageFiles) check(existsSync(file), `Page listed in vite.config.js is missing: ${rel(file)}`);

// Routes the site links to, derived from the page files: /menu -> menu/index.html
const routes = new Set(["/"]);
for (const file of pageFiles) {
  const r = "/" + rel(file).replace(/\\/g, "/").replace(/(^|\/)index\.html$/, "").replace(/\.html$/, "");
  routes.add(r === "/" ? "/" : r.replace(/\/$/, ""));
}

const include = (html, from) =>
  html.replace(/<!--\s*@include\s+([\w/-]+)\s*-->/g, (_, name) => {
    const partial = join(root, "partials", `${name}.html`);
    if (!existsSync(partial)) {
      failures.push(`${rel(from)} includes a missing partial: partials/${name}.html`);
      return "";
    }
    passes++;
    return include(readFileSync(partial, "utf8"), partial);
  });

for (const file of pageFiles.filter(existsSync)) {
  const html = include(readFileSync(file, "utf8"), file);
  check(/<title>[^<]{5,}<\/title>/.test(html), `${rel(file)} has no <title>`);
  check(/<meta name="viewport"/.test(html), `${rel(file)} has no viewport meta tag`);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  check(!dupes.length, `${rel(file)} has duplicate ids: ${[...new Set(dupes)].join(", ")}`);

  for (const [, attr, url] of html.matchAll(/\s(href|src)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|tel:|#|data:)/.test(url)) continue;
    const path = url.split(/[?#]/)[0];
    if (path.startsWith("/api/")) continue;
    if (routes.has(path.replace(/\/$/, "") || "/")) {
      passes++;
      continue;
    }
    const target = path.startsWith("/") ? join(root, path) : resolve(dirname(file), path);
    check(existsSync(target) && statSync(target).isFile(), `${rel(file)}: ${attr}="${url}" does not point to a page or file`);
  }
}

// Brand assets that must ship with the repo.
for (const asset of ["assets/fresh-batch-logo.jpg", "assets/brand-menu-banner.png", "assets/thank-you-card.png"]) {
  check(existsSync(join(root, asset)), `Brand asset missing: ${asset}`);
}

// ---------- JavaScript syntax ----------
for (const f of readdirSync(join(root, "src")).filter((f) => f.endsWith(".js"))) {
  try {
    execFileSync(process.execPath, ["--check", join(root, "src", f)], { stdio: "pipe" });
    passes++;
  } catch (err) {
    failures.push(`Syntax error in src/${f}:\n${err.stderr}`);
  }
}

// ---------- Database migrations ----------
const migrationsDir = join(root, "netlify/database/migrations");
const migrations = existsSync(migrationsDir) ? readdirSync(migrationsDir).sort() : [];
check(migrations.length > 0, "No database migrations found in netlify/database/migrations/");
for (const m of migrations) {
  const full = join(migrationsDir, m);
  const isDir = statSync(full).isDirectory();
  check(/^\d+_[\w-]+(\.sql)?$/.test(m), `Migration name must be <number>_<slug>.sql: ${m}`);
  check(isDir ? existsSync(join(full, "migration.sql")) : m.endsWith(".sql"), `Migration ${m} has no SQL file`);
}
const latest = migrations.at(-1)?.replace(/\.sql$/, "");
const schemaFile = join(root, "database/schema.sql");
check(existsSync(schemaFile), "database/schema.sql is missing");
if (latest && existsSync(schemaFile)) {
  check(
    readFileSync(schemaFile, "utf8").includes(`Current as of migration: ${latest}`),
    `database/schema.sql is out of date: update it to match migration ${latest} and its "Current as of migration" line`
  );
}

// ---------- Config and secrets ----------
check(existsSync(join(root, "netlify/server/index.mts")), "Rewards API netlify/server/index.mts is missing");
check(existsSync(join(root, ".env.example")), ".env.example is missing");
const toml = readFileSync(join(root, "netlify.toml"), "utf8");
check(/command\s*=\s*"npm run build"/.test(toml) && /publish\s*=\s*"dist"/.test(toml), "netlify.toml must build with `npm run build` and publish dist");
check(!/from\s*=\s*"\/\*"[\s\S]{0,80}status\s*=\s*200/.test(toml), "netlify.toml has a catch-all rewrite that would hide /api and 404s");
try {
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n");
  const bad = tracked.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example"));
  check(!bad.length, `Secret env files are committed: ${bad.join(", ")}`);
  check(!tracked.some((f) => f.startsWith("node_modules/") || f.startsWith("dist/")), "node_modules/ or dist/ is committed");
} catch {
  // not a git checkout (e.g. a zip download): skip
}

// ---------- Production build (optional) ----------
if (process.argv.includes("--dist")) {
  const dist = join(root, "dist");
  check(existsSync(dist), "dist/ not found: run `npm run build` first");
  for (const file of pageFiles) {
    const out = join(dist, rel(file));
    check(existsSync(out), `Build output missing: dist/${rel(file)}`);
    if (existsSync(out)) {
      const html = readFileSync(out, "utf8");
      check(!html.includes("@include"), `dist/${rel(file)} still contains an unprocessed @include`);
      check(/<script type="module"[^>]+src="\/assets\//.test(html), `dist/${rel(file)} has no bundled script`);
    }
  }
}

if (failures.length) {
  console.error(`✖ ${failures.length} problem(s) found (${passes} checks passed):\n`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`✔ All ${passes} checks passed${process.argv.includes("--dist") ? " (source + build)" : ""}.`);
