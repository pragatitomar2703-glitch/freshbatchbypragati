// HTTP smoke tests for The Fresh Batch website and Rewards API.
//
// Runs against a running copy of the site; nothing is written to the database.
//
//   npm run test:local                      # against `netlify dev` (Vite URL, http://localhost:5173)
//   npm run test:smoke -- --url https://deploy-preview-1--your-site.netlify.app
//
// --local is for the Vite dev server: it skips the checks that only Netlify
// performs (redirect aliases and serving the branded 404.html page).
//
// Covers: every page route (with and without a trailing slash), the 404 page,
// redirect aliases, images/CSS/JS referenced by the pages, and the Rewards API's
// access rules (public config, sign-in required, staff-only routes, cross-site
// and non-JSON requests refused, unknown routes). Signed-in journeys need
// Netlify Identity, which only runs on Netlify; see docs/TESTING.md.

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const LOCAL = process.argv.includes("--local");
const BASE = (arg("--url") || process.env.BASE_URL || "http://localhost:5173").replace(/\/$/, "");
const ORIGIN = new URL(BASE).origin;

let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (err) {
    failures.push(`${name}: ${err.message}`);
    console.log(`  ✖ ${name}\n      ${err.message}`);
  }
}

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

const get = (path, init = {}) => fetch(BASE + path, { redirect: "manual", ...init });

async function expectStatus(res, status) {
  assert(res.status === status, `expected HTTP ${status}, got ${res.status}`);
  return res;
}

async function bodyJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`expected JSON, got: ${text.slice(0, 120)}`);
  }
}

const postJson = (path, body, headers = {}) =>
  get(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

console.log(`Smoke testing ${BASE}${LOCAL ? " (local mode)" : ""}\n`);

// ---------- Pages ----------
console.log("Pages");
const pages = [
  ["/", "The Fresh Batch by Pragati", ['id="productGrid"', 'id="rewardsPanel"', 'id="about"', 'id="contact"']],
  ["/menu", "Our Menu", ['id="productGrid"', 'id="filters"']],
  ["/menu/", "Our Menu", ['id="productGrid"']],
  ["/rewards", "Rewards Club", ['id="rewardsPanel"', 'id="stamps"']],
  ["/rewards/", "Rewards Club", ['id="rewardsPanel"']],
  ["/our-story", "Our Story", ['id="about"']],
  ["/contact", "Contact", ['id="contact"', "wa.me/917709553595"]],
  ["/admin", "Staff dashboard", ['id="adminApp"']],
];
const pageHtml = {};
for (const [path, title, markers] of pages) {
  await test(`GET ${path} → 200 "${title}"`, async () => {
    const res = await expectStatus(await get(path), 200);
    const html = await res.text();
    pageHtml[path] = html;
    const t = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
    assert(t.includes(title), `title was "${t}"`);
    assert(!html.includes("@include"), "page still contains an unprocessed @include marker");
    for (const m of markers) assert(html.includes(m), `page is missing ${m}`);
    // Shared parts on every customer page.
    if (path !== "/admin") {
      for (const m of ['id="mainNav"', 'id="cartDrawer"', 'id="whatsappOrder"', 'id="year"']) {
        assert(html.includes(m), `shared header/cart/footer missing ${m}`);
      }
    }
  });
}

await test("Unknown page → 404 with the branded not-found page", async () => {
  const res = await expectStatus(await get("/this-page-does-not-exist"), 404);
  const html = await res.text();
  if (LOCAL) return; // Vite answers 404 itself; Netlify serves dist/404.html
  assert(/isn(&#39;|')t on the menu/.test(html), "404 body is not the branded page");
});

if (!LOCAL) {
  console.log("\nRedirect aliases");
  for (const [from, to] of [
    ["/about", "/our-story"],
    ["/story", "/our-story"],
    ["/rewards-club", "/rewards"],
    ["/order", "/menu"],
  ]) {
    await test(`${from} → 301 ${to}`, async () => {
      const res = await expectStatus(await get(from), 301);
      const loc = res.headers.get("location") ?? "";
      assert(new URL(loc, BASE).pathname.replace(/\/$/, "") === to, `Location was "${loc}"`);
    });
  }
}

// ---------- Assets ----------
console.log("\nAssets referenced by the pages");
const assetUrls = new Set();
for (const html of Object.values(pageHtml)) {
  for (const [, url] of html.matchAll(/\s(?:src|href)="(\/[^"#?]*\.(?:jpg|jpeg|png|webp|svg|css|js|mjs|ts))"/g)) {
    if (!url.startsWith("/@")) assetUrls.add(url);
  }
}
await test("Pages reference the brand images, stylesheet and scripts", async () => {
  const all = [...assetUrls].join(" ");
  for (const name of ["fresh-batch-logo", "brand-menu-banner", "thank-you-card"]) {
    assert(all.includes(name), `no page references ${name}`);
  }
  assert(/\.css/.test(all), "no stylesheet referenced");
  assert(/\.(js|mjs|ts)\b/.test(all), "no script referenced");
});
for (const url of assetUrls) {
  await test(`GET ${url} → 200`, async () => {
    const res = await expectStatus(await get(url), 200);
    await res.arrayBuffer();
  });
}

// ---------- Rewards API ----------
console.log("\nRewards API");
await test("GET /api/rewards/config → 200 public settings, not cached", async () => {
  const res = await expectStatus(await get("/api/rewards/config"), 200);
  const data = await bodyJson(res);
  assert(data.stampsRequired === 6, `stampsRequired was ${data.stampsRequired}`);
  assert(typeof data.minPurchase === "number" && data.minPurchase >= 0, `minPurchase was ${data.minPurchase}`);
  assert((res.headers.get("cache-control") ?? "").includes("no-store"), "Cache-Control is not no-store");
});

for (const path of [
  "/api/rewards/me",
  "/api/admin/me",
  "/api/admin/members",
  "/api/admin/members?q=FB-",
  "/api/admin/members/1",
  "/api/admin/activity",
]) {
  await test(`GET ${path} signed out → 401`, async () => {
    const data = await bodyJson(await expectStatus(await get(path), 401));
    assert(typeof data.error === "string" && data.error.length > 0, "no error message");
  });
}

await test("GET /api/rewards/me with an invalid token → 401", async () => {
  await expectStatus(await get("/api/rewards/me", { headers: { Authorization: "Bearer not-a-real-token" } }), 401);
  await expectStatus(await get("/api/rewards/me", { headers: { Cookie: "nf_jwt=not-a-real-token" } }), 401);
});

const writeRoutes = [
  ["/api/rewards/me", { fullName: "Test", phone: "9876543210" }],
  ["/api/admin/members/1/stamps", { purchaseAmount: 200, confirmEligible: true }],
  ["/api/admin/members/1/redeem", {}],
  ["/api/admin/stamps/1/void", { reason: "test" }],
];
for (const [path, body] of writeRoutes) {
  await test(`POST ${path} from another website → 403`, async () => {
    await expectStatus(await postJson(path, body, { Origin: "https://evil.example" }), 403);
  });
  await test(`POST ${path} without an Origin → 403`, async () => {
    const res = await get(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await expectStatus(res, 403);
  });
  await test(`POST ${path} same-site but signed out → 401`, async () => {
    await expectStatus(await postJson(path, body), 401);
  });
}

await test("POST /api/rewards/me as a form (not JSON) → 415", async () => {
  const res = await get("/api/rewards/me", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN },
    body: "fullName=Test",
  });
  await expectStatus(res, 415);
});

await test("Unknown API route → 404 JSON", async () => {
  const data = await bodyJson(await expectStatus(await get("/api/nothing-here"), 404));
  assert(data.error === "Not found", `error was ${JSON.stringify(data.error)}`);
});

await test("Wrong method on an API route → 404", async () => {
  await expectStatus(await get("/api/rewards/config", { method: "DELETE" }), 404);
});

console.log(`\n${failures.length ? "✖" : "✔"} ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
