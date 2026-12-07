// Source validation for The Fresh Batch by Pragati (GitHub Pages + Supabase).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import viteConfig from "../vite.config.js";

const root = resolve(import.meta.dirname, "..");
const rel = (p) => relative(root, p) || ".";
const failures = [];
let passed = 0;
const check = (ok, message) => (ok ? passed++ : failures.push(message));
const pages = Object.values(viteConfig.build.rolldownOptions.input);

for (const file of pages) check(existsSync(file), "Missing page: " + rel(file));

const routes = new Set(["/"]);
for (const file of pages) {
  const route = "/" + rel(file).replace(/\\/g, "/").replace(/(^|\/)index\.html$/, "").replace(/\.html$/, "");
  routes.add(route === "/" ? "/" : route.replace(/\/$/, ""));
}

const expand = (html, from) => html.replace(/<!--\s*@include\s+([\w/-]+)\s*-->/g, (_, name) => {
  const target = join(root, "partials", name + ".html");
  if (!existsSync(target)) {
    failures.push(rel(from) + " includes missing partials/" + name + ".html");
    return "";
  }
  passed++;
  return expand(readFileSync(target, "utf8"), target);
});

for (const file of pages.filter(existsSync)) {
  const html = expand(readFileSync(file, "utf8"), file);
  check(/<title>[^<]{5,}<\/title>/.test(html), rel(file) + " has no page title");
  check(/<meta name="viewport"/.test(html), rel(file) + " has no viewport tag");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  check(new Set(ids).size === ids.length, rel(file) + " has duplicate element IDs");
  for (const [, attr, url] of html.matchAll(/\s(href|src)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|tel:|#|data:)/.test(url)) continue;
    const path = url.split(/[?#]/)[0];
    if (routes.has(path.replace(/\/$/, "") || "/")) { passed++; continue; }
    const target = path.startsWith("/") ? join(root, path) : resolve(dirname(file), path);
    const publicTarget = path.startsWith("/") ? join(root, "public", path.slice(1)) : null;
    check((existsSync(target) && statSync(target).isFile()) || (publicTarget && existsSync(publicTarget) && statSync(publicTarget).isFile()), rel(file) + ": broken " + attr + "=\"" + url + "\"");
  }
}

for (const asset of ["assets/fresh-batch-logo.jpg", "assets/brand-menu-banner.png", "assets/thank-you-card.png"]) {
  check(existsSync(join(root, asset)), "Missing brand asset: " + asset);
}

for (const file of readdirSync(join(root, "src")).filter((name) => name.endsWith(".js"))) {
  try {
    execFileSync(process.execPath, ["--check", join(root, "src", file)], { stdio: "pipe" });
    passed++;
  } catch (error) {
    failures.push("Syntax error in src/" + file + ": " + error.stderr);
  }
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
for (const name of ["@netlify/identity", "@netlify/database", "@netlify/server"]) {
  check(!pkg.dependencies?.[name] && !pkg.devDependencies?.[name], "Legacy Netlify package still configured: " + name);
}
const authSource = readFileSync(join(root, "src/auth.js"), "utf8");
check(authSource.includes("/functions/v1/rewards-api"), "Rewards API must call the Supabase Edge Function");
check(authSource.includes("auth/v1"), "Authentication must use Supabase Auth");
check(authSource.includes('authRequest("otp"'), "Customer phone OTP request must use Supabase Auth OTP endpoint");
check(authSource.includes('authRequest("verify"'), "Customer phone OTP verification must use Supabase Auth verify endpoint");
check(authSource.includes('type: "sms"'), "Customer OTP must use SMS verification");
check(existsSync(join(root, "src/supabase-config.js")), "Supabase frontend config is missing");
check(existsSync(join(root, "supabase/functions/rewards-api/index.ts")), "Supabase Edge Function source is missing");
check(existsSync(join(root, "public/CNAME")), "GitHub Pages CNAME is missing");
check(existsSync(join(root, "public/.nojekyll")), "GitHub Pages .nojekyll is missing");
check(existsSync(join(root, "public/styles.css")), "Public main stylesheet is missing");

const rewardsUi = readFileSync(join(root, "partials/sections/rewards.html"), "utf8");
check(!/type="email"|name="email"|name="password"/i.test(rewardsUi), "Customer Rewards Club UI must not request email or password");
const customerJs = readFileSync(join(root, "src/main.js"), "utf8");
check(customerJs.includes("requestPhoneOtp") && customerJs.includes("verifyPhoneOtp"), "Customer Rewards Club must support SMS OTP login");
check(!/requestPasswordRecovery|forgotPassword|name="password"|type="email"/i.test(customerJs), "Customer Rewards Club browser flow must not request email or password");
const adminJs = readFileSync(join(root, "src/admin.js"), "utf8");
check(adminJs.includes("New member joined") && adminJs.includes("setInterval"), "Admin dashboard must show and refresh new-member notifications");
const browserJs = readdirSync(join(root, "src")).filter((name) => name.endsWith(".js"))
  .map((name) => readFileSync(join(root, "src", name), "utf8")).join("\n");
check(!/sb_secret_|service_role|SUPABASE_SERVICE_ROLE_KEY/i.test(browserJs), "Server-only Supabase key found in browser code");

if (process.argv.includes("--dist")) {
  const dist = join(root, "dist");
  check(existsSync(dist), "dist/ missing: run npm run build first");
  for (const file of pages) {
    const output = join(dist, rel(file));
    check(existsSync(output), "Build output missing dist/" + rel(file));
    if (existsSync(output)) {
      const html = readFileSync(output, "utf8");
      check(!html.includes("@include"), "dist/" + rel(file) + " contains unprocessed HTML includes");
    }
  }
  check(existsSync(join(dist, "CNAME")), "Build output is missing CNAME");
  check(existsSync(join(dist, "styles.css")), "Build output is missing the main stylesheet");
  if (existsSync(join(dist, "styles.css"))) {
    const css = readFileSync(join(dist, "styles.css"), "utf8");
    check(css.length > 15000 && css.includes(".site-header") && css.includes(".hero"), "Production main stylesheet is incomplete");
  }
}

if (failures.length) {
  console.error("✖ " + failures.length + " issue(s), " + passed + " checks passed:\n" + failures.map((x) => " - " + x).join("\n"));
  process.exit(1);
}
console.log("✔ All " + passed + " checks passed" + (process.argv.includes("--dist") ? " (including dist)" : "") + ".");
