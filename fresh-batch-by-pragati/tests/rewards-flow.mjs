// End-to-end test of the Rewards Club rules against the real API and a local database,
// using a stand-in for Netlify Identity (which does not run locally).
//
// The API verifies every sign-in by calling <site URL>/.netlify/identity/user.
// This script starts a tiny fake Identity service that accepts a few test tokens,
// so the API can be started with its site URL pointing at it:
//
//   # terminal 1 — start the API with the fake Identity service as its site URL
//   REWARDS_TEST_IDENTITY_URL=http://localhost:9999 netlify dev
//   # terminal 2
//   npm run test:flow
//
// Options: --api http://localhost:8889 (where the API runs), --identity-port 9999.
//
// It writes test members, stamps and redemptions to the LOCAL database only.
// Each run uses fresh ids and phone numbers, so it can be repeated.
// NEVER point --api at a deployed site: it would refuse the fake tokens anyway,
// because deployed sites verify tokens with the real Identity service.

import { createServer } from "node:http";
import { randomInt } from "node:crypto";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const API = arg("--api", "http://localhost:8889").replace(/\/$/, "");
const IDENTITY_PORT = Number(arg("--identity-port", 9999));
const ORIGIN = new URL(API).origin;
if (!/^(localhost|127\.0\.0\.1)$/.test(new URL(API).hostname)) {
  console.error("Refusing to run: --api must be a local address (this test writes data).");
  process.exit(2);
}

// ---------- Fake Identity service ----------
const run = `${Date.now().toString(36)}${randomInt(1000)}`;
const phoneOf = () => `9${String(randomInt(100_000_000, 999_999_999))}`;
const users = {
  customer: { id: `test-customer-${run}`, email: `customer-${run}@example.com`, roles: [], name: "Asha Customer", phone: phoneOf() },
  other: { id: `test-other-${run}`, email: `other-${run}@example.com`, roles: [], name: "Other Customer", phone: phoneOf() },
  staff: { id: `test-staff-${run}`, email: `staff-${run}@example.com`, roles: ["staff"], name: "Counter Staff", phone: phoneOf() },
  admin: { id: `test-admin-${run}`, email: `admin-${run}@example.com`, roles: ["admin"], name: "Owner Admin", phone: phoneOf() },
};
const tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [`token-${k}-${run}`, u]));
const tokenFor = (k) => `token-${k}-${run}`;

const identity = createServer((req, res) => {
  const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const u = tokens[token];
  if (req.url !== "/.netlify/identity/user" || !u) {
    res.writeHead(401, { "content-type": "application/json" }).end('{"msg":"invalid token"}');
    return;
  }
  res.writeHead(200, { "content-type": "application/json" }).end(
    JSON.stringify({
      id: u.id,
      email: u.email,
      user_metadata: { full_name: u.name, phone: u.phone },
      app_metadata: { roles: u.roles },
    })
  );
});
await new Promise((ok) => identity.listen(IDENTITY_PORT, ok));

// ---------- Helpers ----------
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

async function call(who, method, path, body) {
  const headers = { Authorization: `Bearer ${tokenFor(who)}` };
  if (method !== "GET") Object.assign(headers, { "Content-Type": "application/json", Origin: ORIGIN });
  const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = {};
  try {
    data = await res.json();
  } catch {
    // empty
  }
  return { status: res.status, data };
}
async function expect(who, method, path, body, status) {
  const r = await call(who, method, path, body);
  assert(r.status === status, `expected ${status}, got ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
  return r.data;
}
// A valid stamp request; allowRepeat skips the 60-second double-tap guard unless overridden.
const stamp = (extra = {}) => ({ purchaseAmount: 250, confirmEligible: true, allowRepeat: true, ...extra });
const addStamp = (who, memberId, body, status) => expect(who, "POST", `/api/admin/members/${memberId}/stamps`, body, status);

// ---------- Flow ----------
console.log(`Rewards Club flow against ${API} (fake Identity on :${IDENTITY_PORT}, run ${run})\n`);

let member;
let memberId;

await test("Stand-in Identity is in use (API accepts a test token)", async () => {
  const r = await call("customer", "GET", "/api/rewards/me");
  assert(
    r.status === 200,
    `got ${r.status}. Start the API with REWARDS_TEST_IDENTITY_URL=http://localhost:${IDENTITY_PORT} netlify dev (see the top of this file).`
  );
});
if (failures.length) {
  identity.close();
  process.exit(1);
}

console.log("\nCustomer registration");
await test("New customer has no card yet", async () => {
  const d = await expect("customer", "GET", "/api/rewards/me", null, 200);
  assert(d.member === null, "member should be null");
  assert(d.user.email === users.customer.email && d.user.isStaff === false, "wrong user summary");
  assert(d.config.stampsRequired === 6, "config missing");
});
await test("Joining with a short name → 422", () =>
  expect("customer", "POST", "/api/rewards/me", { fullName: "A", phone: users.customer.phone }, 422));
await test("Joining with an invalid phone → 422", () =>
  expect("customer", "POST", "/api/rewards/me", { fullName: "Asha", phone: "12345" }, 422));
await test("Joining creates a member with an FB- code and an empty card", async () => {
  const d = await expect("customer", "POST", "/api/rewards/me", { fullName: users.customer.name, phone: users.customer.phone }, 200);
  member = d.member;
  memberId = member?.id;
  assert(/^FB-[A-HJ-NP-Z2-9]{6}$/.test(member.memberCode), `code was ${member.memberCode}`);
  assert(member.activeStamps === 0 && member.lifetimeStamps === 0 && member.rewardsRedeemed === 0, "card not empty");
  assert(member.phone === `91${users.customer.phone}`, `phone stored as ${member.phone}`);
});
await test("Updating the profile keeps the same member code", async () => {
  const d = await expect("customer", "POST", "/api/rewards/me", { fullName: "Asha C.", phone: `0${users.customer.phone}` }, 200);
  assert(d.member.memberCode === member.memberCode, "member code changed");
  assert(d.member.fullName === "Asha C.", "name not updated");
});
await test("A second account can't use the same WhatsApp number → 409", () =>
  expect("other", "POST", "/api/rewards/me", { fullName: "Other", phone: users.customer.phone }, 409));

console.log("\nStaff authorisation");
for (const [method, path, body] of [
  ["GET", "/api/admin/me"],
  ["GET", "/api/admin/members"],
  ["GET", "/api/admin/activity"],
  ["GET", "/api/admin/members/1"],
  ["POST", "/api/admin/members/1/stamps", { purchaseAmount: 100, confirmEligible: true }],
  ["POST", "/api/admin/members/1/redeem", {}],
  ["POST", "/api/admin/stamps/1/void", { reason: "nope" }],
]) {
  await test(`Customer (no role) ${method} ${path} → 403`, () => expect("customer", method, path, body, 403));
}
await test("Staff role is recognised", async () => {
  const d = await expect("staff", "GET", "/api/admin/me", null, 200);
  assert(d.roles.includes("staff"), "roles missing");
});
await test("Admin role is recognised", async () => {
  const d = await expect("admin", "GET", "/api/admin/me", null, 200);
  assert(d.roles.includes("admin"), "roles missing");
});

console.log("\nMember lookup");
for (const [label, q] of [
  ["member code", member?.memberCode],
  ["code without FB-", member?.memberCode?.slice(3).toLowerCase()],
  ["last 6 phone digits", users.customer.phone.slice(-6)],
  ["email", users.customer.email.toUpperCase()],
  ["name", "asha c"],
]) {
  await test(`Staff finds the member by ${label}`, async () => {
    const d = await expect("staff", "GET", `/api/admin/members?q=${encodeURIComponent(q)}`, null, 200);
    assert(d.members.some((m) => m.id === memberId), "member not in results");
  });
}
await test("Unknown member → 404", () => expect("staff", "GET", "/api/admin/members/999999999", null, 404));

console.log("\nStamps");
await test("Stamp without confirming eligibility → 422", () =>
  addStamp("staff", memberId, stamp({ confirmEligible: false }), 422));
await test("Stamp with no bill amount → 422", () => addStamp("staff", memberId, stamp({ purchaseAmount: 0 }), 422));
let firstStampId;
await test("Staff adds a stamp → 1 active", async () => {
  const d = await addStamp("staff", memberId, stamp({ billReference: `BILL-${run}-1`, note: "first visit", allowRepeat: undefined }), 200);
  assert(d.member.activeStamps === 1, `active ${d.member.activeStamps}`);
  const s = d.history.find((h) => h.type === "stamp");
  firstStampId = s.id;
  assert(s.staffEmail === users.staff.email && s.purchaseAmount === 250, "stamp not recorded with staff and amount");
});
await test("Second stamp within a minute needs confirmation → 409 recent_stamp", async () => {
  const d = await addStamp("staff", memberId, stamp({ allowRepeat: undefined }), 409);
  assert(d.code === "recent_stamp", `code ${d.code}`);
});
await test("Same bill reference can't earn a second stamp → 409", () =>
  addStamp("staff", memberId, stamp({ billReference: `bill-${run}-1` }), 409));
await test("Confirmed repeat stamp → 2 active", async () => {
  const d = await addStamp("staff", memberId, stamp({ billReference: `BILL-${run}-2` }), 200);
  assert(d.member.activeStamps === 2, `active ${d.member.activeStamps}`);
});
await test("Redeem before 6 stamps → 409", () => expect("staff", "POST", `/api/admin/members/${memberId}/redeem`, {}, 409));

console.log("\nRemoving a stamp");
await test("Removing without a reason → 422", () => expect("staff", "POST", `/api/admin/stamps/${firstStampId}/void`, { reason: "" }, 422));
await test("Removing with a reason → 1 active, kept in staff history", async () => {
  const d = await expect("admin", "POST", `/api/admin/stamps/${firstStampId}/void`, { reason: "Added by mistake" }, 200);
  assert(d.member.activeStamps === 1, `active ${d.member.activeStamps}`);
  const s = d.history.find((h) => h.id === firstStampId && h.type === "stamp");
  assert(s?.voidedAt && s.voidReason === "Added by mistake" && s.voidedBy === users.admin.email, "void not audited");
});
await test("Removing the same stamp twice → 409", () =>
  expect("staff", "POST", `/api/admin/stamps/${firstStampId}/void`, { reason: "again" }, 409));
await test("The removed stamp's bill reference can be used again", () =>
  addStamp("staff", memberId, stamp({ billReference: `BILL-${run}-1` }), 200));

console.log("\nCompleting and redeeming a card");
await test("Fill the card to 6 stamps", async () => {
  let d;
  for (let i = 3; i <= 6; i++) d = await addStamp("staff", memberId, stamp({ billReference: `BILL-${run}-${i}` }), 200);
  assert(d.member.activeStamps === 6, `active ${d.member.activeStamps}`);
});
await test("A 7th stamp on a full card → 409", () => addStamp("staff", memberId, stamp(), 409));
await test("Customer sees 6/6 and no staff details or removed stamps", async () => {
  const d = await expect("customer", "GET", "/api/rewards/me", null, 200);
  assert(d.member.activeStamps === 6, `active ${d.member.activeStamps}`);
  assert(!d.history.some((h) => "staffEmail" in h || h.note), "customer history leaks staff details or notes");
  assert(!d.history.some((h) => h.voidedAt), "customer history shows removed stamps");
});
let redeemedStampId;
await test("Staff redeems → new empty card, 1 reward, 6 lifetime stamps", async () => {
  const d = await expect("staff", "POST", `/api/admin/members/${memberId}/redeem`, { rewardNote: "Free cinnamon roll" }, 200);
  assert(d.member.activeStamps === 0, `active ${d.member.activeStamps}`);
  assert(d.member.rewardsRedeemed === 1, `redeemed ${d.member.rewardsRedeemed}`);
  assert(d.member.lifetimeStamps === 6, `lifetime ${d.member.lifetimeStamps}`);
  redeemedStampId = d.history.find((h) => h.type === "stamp" && h.redemptionId)?.id;
  assert(d.history.some((h) => h.type === "redemption" && h.rewardNote === "Free cinnamon roll"), "redemption not in history");
});
await test("A redeemed stamp can't be removed → 409", () =>
  expect("staff", "POST", `/api/admin/stamps/${redeemedStampId}/void`, { reason: "too late" }, 409));
await test("Stamping restarts on the new card", async () => {
  const d = await addStamp("staff", memberId, stamp(), 200);
  assert(d.member.activeStamps === 1, `active ${d.member.activeStamps}`);
});

console.log("\nStaff's own card");
let staffMemberId;
await test("Staff can join the club as a customer", async () => {
  const d = await expect("staff", "POST", "/api/rewards/me", { fullName: users.staff.name, phone: users.staff.phone }, 200);
  staffMemberId = d.member.id;
  assert(d.user.isStaff === true, "isStaff should be true");
});
await test("Staff can't stamp their own card → 403", () => addStamp("staff", staffMemberId, stamp(), 403));
await test("Another staff member can → 200", () => addStamp("admin", staffMemberId, stamp(), 200));
await test("Staff can't redeem their own card → 403", () =>
  expect("staff", "POST", `/api/admin/members/${staffMemberId}/redeem`, {}, 403));

console.log("\nDashboard");
await test("Recent activity lists this run's stamps and redemption, with totals", async () => {
  const d = await expect("admin", "GET", "/api/admin/activity", null, 200);
  assert(d.activity.some((a) => a.type === "redemption" && a.memberId === memberId), "redemption missing");
  assert(d.activity.some((a) => a.type === "stamp" && a.memberId === staffMemberId), "stamp missing");
  assert(d.totals.members >= 2 && d.totals.stamps30d >= 8 && d.totals.redemptions30d >= 1, JSON.stringify(d.totals));
});
await test("Member detail for staff includes full audit history", async () => {
  const d = await expect("staff", "GET", `/api/admin/members/${memberId}`, null, 200);
  assert(d.history.filter((h) => h.type === "stamp").length === 8, `stamps in history: ${d.history.filter((h) => h.type === "stamp").length}`);
  assert(d.history.every((h) => h.type !== "stamp" || h.staffEmail), "stamp without staff email");
});

identity.close();
console.log(`\n${failures.length ? "✖" : "✔"} ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
