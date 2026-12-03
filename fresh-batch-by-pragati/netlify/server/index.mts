// Rewards Club API for The Fresh Batch by Pragati.
//
// Customers sign in with Netlify Identity and can view their own card.
// Only Identity users with the "admin" or "staff" role can issue stamps,
// redeem completed cards or void mistaken stamps. Every rule is enforced here,
// never in the browser.

import { getContext, type Config, type Context } from "@netlify/server";
import { getDatabase } from "@netlify/database";
import { randomInt } from "node:crypto";

const STAMPS_REQUIRED = 6;
const STAFF_ROLES = ["admin", "staff"];
// Minimum bill value (INR) for a purchase to earn a stamp. 0 means any paid purchase.
const MIN_PURCHASE = Math.max(0, Number(process.env.REWARDS_MIN_PURCHASE ?? 0) || 0);
// Guards against accidental double-taps issuing two stamps for one purchase.
const DUPLICATE_WINDOW_SECONDS = 60;

const db = getDatabase();
const pool: any = db.pool;
// Outbound connections are closed after 60 s idle, so release idle clients sooner.
if (pool?.options) pool.options.idleTimeoutMillis = 30_000;
pool?.on?.("error", (err: unknown) => console.error("Database pool error", err));

type AuthUser = {
  id: string;
  email: string;
  name: string;
  phone: string;
  roles: string[];
};

class HttpError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "Netlify-CDN-Cache-Control": "no-store" },
  });

// ---------- Authentication ----------

function readToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim() || null;
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)nf_jwt=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

// The Identity endpoint is always derived from the site URL Netlify provides,
// never from request headers, so a spoofed Host cannot redirect verification.
function identityBase(): string | null {
  // Local automated tests only (tests/rewards-flow.mjs): under `netlify dev`, a
  // stand-in Identity service on localhost can be used, because Netlify Identity
  // does not run locally. Ignored on Netlify and for any non-localhost address.
  const testIdentity = process.env.REWARDS_TEST_IDENTITY_URL;
  if (testIdentity && process.env.NETLIFY_DEV === "true") {
    try {
      if (/^(localhost|127\.0\.0\.1)$/.test(new URL(testIdentity).hostname)) return testIdentity;
    } catch {
      // invalid URL: ignore
    }
  }
  if (process.env.URL) return process.env.URL;
  try {
    return getContext().site?.url ?? null;
  } catch {
    return null;
  }
}

// Verifies the token from *this* request with the Identity service, which checks
// the signature and expiry and returns the authoritative user record, including
// the server-controlled roles in app_metadata.
async function authenticate(req: Request): Promise<AuthUser | null> {
  const token = readToken(req);
  const base = identityBase();
  if (!token || !base) return null;
  try {
    const res = await fetch(new URL("/.netlify/identity/user", base), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const u = await res.json();
    if (!u?.id) return null;
    return {
      id: String(u.id),
      email: String(u.email ?? ""),
      name: String(u.user_metadata?.full_name ?? ""),
      phone: String(u.user_metadata?.phone ?? ""),
      roles: Array.isArray(u.app_metadata?.roles) ? u.app_metadata.roles.map(String) : [],
    };
  } catch (err) {
    console.error("Identity verification failed", err);
    return null;
  }
}

async function requireUser(req: Request): Promise<AuthUser> {
  const user = await authenticate(req);
  if (!user) throw new HttpError(401, "Please sign in to continue.");
  return user;
}

async function requireStaff(req: Request): Promise<AuthUser> {
  const user = await requireUser(req);
  if (!user.roles.some((r) => STAFF_ROLES.includes(r))) {
    throw new HttpError(403, "Only Fresh Batch staff can do this.");
  }
  return user;
}

// Basic CSRF protection: state-changing requests must be same-origin JSON.
function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  let originHost = "";
  try {
    originHost = origin ? new URL(origin).host : "";
  } catch {
    // malformed or opaque ("null") origin
  }
  if (!originHost) throw new HttpError(403, "Request refused.");
  const allowed = new Set(
    [req.headers.get("x-forwarded-host"), req.headers.get("host"), new URL(req.url).host].filter(Boolean)
  );
  if (process.env.URL) allowed.add(new URL(process.env.URL).host);
  if (process.env.DEPLOY_PRIME_URL) allowed.add(new URL(process.env.DEPLOY_PRIME_URL).host);
  if (!allowed.has(originHost)) throw new HttpError(403, "Request refused.");
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) {
    throw new HttpError(415, "Expected a JSON request.");
  }
}

async function readBody(req: Request): Promise<Record<string, any>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    throw new HttpError(400, "Invalid request body.");
  }
}

// ---------- Helpers ----------

const cleanText = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

function normalizePhone(value: unknown): string {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) {
    throw new HttpError(422, "Please enter a valid mobile number, e.g. 98765 43210.");
  }
  return digits;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newMemberCode() {
  let code = "FB-";
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

async function withTransaction<T>(fn: (client: any) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const MEMBER_COLUMNS = `m.id, m.email, m.full_name AS "fullName", m.phone, m.member_code AS "memberCode",
  m.created_at AS "createdAt",
  (SELECT COUNT(*)::int FROM reward_stamps s WHERE s.member_id = m.id AND s.redemption_id IS NULL AND s.voided_at IS NULL) AS "activeStamps",
  (SELECT COUNT(*)::int FROM reward_stamps s WHERE s.member_id = m.id AND s.voided_at IS NULL) AS "lifetimeStamps",
  (SELECT COUNT(*)::int FROM reward_redemptions r WHERE r.member_id = m.id) AS "rewardsRedeemed"`;

async function memberById(id: number) {
  const { rows } = await pool.query(`SELECT ${MEMBER_COLUMNS} FROM reward_members m WHERE m.id = $1`, [id]);
  return rows[0] ?? null;
}

async function memberByIdentity(identityId: string) {
  const { rows } = await pool.query(`SELECT ${MEMBER_COLUMNS} FROM reward_members m WHERE m.identity_id = $1`, [
    identityId,
  ]);
  return rows[0] ?? null;
}

// Full history for a member. Staff see who issued each entry; customers do not.
async function memberHistory(memberId: number, includeStaff: boolean) {
  const staffCols = includeStaff
    ? `, staff_email AS "staffEmail", voided_by_email AS "voidedBy", void_reason AS "voidReason"`
    : "";
  const stamps = await pool.query(
    `SELECT id, 'stamp' AS type, purchase_amount::float8 AS "purchaseAmount", bill_reference AS "billReference",
       ${includeStaff ? "note" : "NULL AS note"}, created_at AS "createdAt", redemption_id AS "redemptionId",
       voided_at AS "voidedAt" ${staffCols}
     FROM reward_stamps WHERE member_id = $1 ${includeStaff ? "" : "AND voided_at IS NULL"}
     ORDER BY created_at DESC LIMIT 100`,
    [memberId]
  );
  const redemptions = await pool.query(
    `SELECT id, 'redemption' AS type, reward_note AS "rewardNote", created_at AS "createdAt"
       ${includeStaff ? `, staff_email AS "staffEmail"` : ""}
     FROM reward_redemptions WHERE member_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [memberId]
  );
  return [...stamps.rows, ...redemptions.rows].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

const publicConfig = () => ({ stampsRequired: STAMPS_REQUIRED, minPurchase: MIN_PURCHASE });

// ---------- Customer routes ----------

async function getMe(req: Request) {
  const user = await requireUser(req);
  const member = await memberByIdentity(user.id);
  return json({
    user: {
      email: user.email,
      name: user.name,
      phone: user.phone,
      isStaff: user.roles.some((r) => STAFF_ROLES.includes(r)),
    },
    member,
    history: member ? await memberHistory(member.id, false) : [],
    config: publicConfig(),
  });
}

async function saveMe(req: Request) {
  assertSameOrigin(req);
  const user = await requireUser(req);
  const body = await readBody(req);
  const fullName = cleanText(body.fullName, 80);
  if (fullName.length < 2) throw new HttpError(422, "Please enter your name.");
  const phone = normalizePhone(body.phone);

  const taken = await pool.query(`SELECT identity_id FROM reward_members WHERE phone = $1`, [phone]);
  if (taken.rows[0] && taken.rows[0].identity_id !== user.id) {
    throw new HttpError(409, "This mobile number is already linked to another Rewards Club account. Please contact us.");
  }

  const existing = await memberByIdentity(user.id);
  if (existing) {
    await pool.query(
      `UPDATE reward_members SET full_name = $1, phone = $2, email = $3, updated_at = NOW() WHERE identity_id = $4`,
      [fullName, phone, user.email, user.id]
    );
  } else {
    let created = false;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      try {
        await pool.query(
          `INSERT INTO reward_members (identity_id, email, full_name, phone, member_code)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (identity_id) DO NOTHING`,
          [user.id, user.email, fullName, phone, newMemberCode()]
        );
        created = true;
      } catch (err: any) {
        if (err?.code === "23505" && String(err?.constraint ?? "").includes("member_code")) continue;
        if (err?.code === "23505") {
          throw new HttpError(409, "This mobile number is already linked to another Rewards Club account.");
        }
        throw err;
      }
    }
    if (!created) throw new HttpError(500, "Could not create your membership. Please try again.");
  }
  return getMe(req);
}

// ---------- Staff routes ----------

async function staffMe(req: Request) {
  const user = await requireStaff(req);
  return json({ email: user.email, name: user.name, roles: user.roles, config: publicConfig() });
}

async function searchMembers(req: Request) {
  await requireStaff(req);
  const q = cleanText(new URL(req.url).searchParams.get("q"), 80);
  if (!q) {
    const { rows } = await pool.query(
      `SELECT ${MEMBER_COLUMNS} FROM reward_members m ORDER BY m.created_at DESC LIMIT 20`
    );
    return json({ members: rows });
  }
  const digits = q.replace(/\D/g, "");
  const like = `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { rows } = await pool.query(
    `SELECT ${MEMBER_COLUMNS} FROM reward_members m
     WHERE UPPER(m.member_code) = UPPER($1)
        OR UPPER(m.member_code) = UPPER('FB-' || $1)
        OR LOWER(m.email) LIKE $2
        OR LOWER(m.full_name) LIKE $2
        OR ($3 <> '' AND LENGTH($3) >= 4 AND m.phone LIKE '%' || $3 || '%')
     ORDER BY m.full_name LIMIT 20`,
    [q, like, digits]
  );
  return json({ members: rows });
}

async function getMemberForStaff(req: Request, memberId: number) {
  await requireStaff(req);
  const member = await memberById(memberId);
  if (!member) throw new HttpError(404, "Member not found.");
  return json({ member, history: await memberHistory(memberId, true), config: publicConfig() });
}

async function addStamp(req: Request, memberId: number) {
  assertSameOrigin(req);
  const staff = await requireStaff(req);
  const body = await readBody(req);

  if (body.confirmEligible !== true) {
    throw new HttpError(422, "Confirm that the purchase meets the Rewards Club criteria before adding a stamp.");
  }
  const amount = Number(body.purchaseAmount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    throw new HttpError(422, "Enter the bill amount for this purchase.");
  }
  if (amount < MIN_PURCHASE) {
    throw new HttpError(422, `Purchases must be at least ₹${MIN_PURCHASE} to earn a stamp.`);
  }
  const billReference = cleanText(body.billReference, 60) || null;
  const note = cleanText(body.note, 200) || null;

  await withTransaction(async (client) => {
    const { rows } = await client.query(`SELECT id, identity_id FROM reward_members WHERE id = $1 FOR UPDATE`, [
      memberId,
    ]);
    const member = rows[0];
    if (!member) throw new HttpError(404, "Member not found.");
    if (member.identity_id === staff.id) {
      throw new HttpError(403, "Staff cannot add stamps to their own card. Ask another team member.");
    }

    const active = await client.query(
      `SELECT COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE created_at > NOW() - make_interval(secs => $2))::int AS recent
       FROM reward_stamps WHERE member_id = $1 AND redemption_id IS NULL AND voided_at IS NULL`,
      [memberId, DUPLICATE_WINDOW_SECONDS]
    );
    if (active.rows[0].n >= STAMPS_REQUIRED) {
      throw new HttpError(409, "This card is already complete. Redeem the reward before adding more stamps.");
    }
    if (active.rows[0].recent > 0 && body.allowRepeat !== true) {
      throw new HttpError(
        409,
        "A stamp was added to this card less than a minute ago. If this is a separate purchase, confirm and try again.",
        "recent_stamp"
      );
    }

    try {
      await client.query(
        `INSERT INTO reward_stamps (member_id, purchase_amount, bill_reference, note, staff_identity_id, staff_email)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [memberId, amount.toFixed(2), billReference, note, staff.id, staff.email]
      );
    } catch (err: any) {
      if (err?.code === "23505") throw new HttpError(409, "This bill reference has already earned a stamp.");
      throw err;
    }
  });

  return getMemberForStaff(req, memberId);
}

async function redeemReward(req: Request, memberId: number) {
  assertSameOrigin(req);
  const staff = await requireStaff(req);
  const body = await readBody(req);
  const rewardNote = cleanText(body.rewardNote, 200) || null;

  await withTransaction(async (client) => {
    const { rows } = await client.query(`SELECT id, identity_id FROM reward_members WHERE id = $1 FOR UPDATE`, [
      memberId,
    ]);
    if (!rows[0]) throw new HttpError(404, "Member not found.");
    if (rows[0].identity_id === staff.id) {
      throw new HttpError(403, "Staff cannot redeem rewards on their own card. Ask another team member.");
    }
    const active = await client.query(
      `SELECT id FROM reward_stamps WHERE member_id = $1 AND redemption_id IS NULL AND voided_at IS NULL
       ORDER BY created_at ASC LIMIT $2`,
      [memberId, STAMPS_REQUIRED]
    );
    if (active.rows.length < STAMPS_REQUIRED) {
      throw new HttpError(409, `This card needs ${STAMPS_REQUIRED} stamps before a reward can be redeemed.`);
    }
    const redemption = await client.query(
      `INSERT INTO reward_redemptions (member_id, reward_note, staff_identity_id, staff_email)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [memberId, rewardNote, staff.id, staff.email]
    );
    await client.query(`UPDATE reward_stamps SET redemption_id = $1 WHERE id = ANY($2::int[])`, [
      redemption.rows[0].id,
      active.rows.map((r: any) => r.id),
    ]);
  });

  return getMemberForStaff(req, memberId);
}

async function voidStamp(req: Request, stampId: number) {
  assertSameOrigin(req);
  const staff = await requireStaff(req);
  const body = await readBody(req);
  const reason = cleanText(body.reason, 200);
  if (reason.length < 3) throw new HttpError(422, "Please give a reason for removing this stamp.");

  const { rows } = await pool.query(
    `UPDATE reward_stamps SET voided_at = NOW(), voided_by_email = $2, void_reason = $3
     WHERE id = $1 AND voided_at IS NULL AND redemption_id IS NULL
     RETURNING member_id`,
    [stampId, staff.email, reason]
  );
  if (!rows[0]) throw new HttpError(409, "Only active stamps that have not been redeemed can be removed.");
  return getMemberForStaff(req, rows[0].member_id);
}

async function recentActivity(req: Request) {
  await requireStaff(req);
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT 'stamp' AS type, s.id, s.created_at AS "createdAt", s.purchase_amount::float8 AS "purchaseAmount",
              s.bill_reference AS "billReference", s.staff_email AS "staffEmail", s.voided_at AS "voidedAt",
              m.id AS "memberId", m.full_name AS "memberName", m.member_code AS "memberCode"
       FROM reward_stamps s JOIN reward_members m ON m.id = s.member_id
       UNION ALL
       SELECT 'redemption', r.id, r.created_at, NULL, r.reward_note, r.staff_email, NULL,
              m.id, m.full_name, m.member_code
       FROM reward_redemptions r JOIN reward_members m ON m.id = r.member_id
     ) a ORDER BY "createdAt" DESC LIMIT 30`
  );
  const totals = await pool.query(
    `SELECT (SELECT COUNT(*)::int FROM reward_members) AS members,
            (SELECT COUNT(*)::int FROM reward_stamps WHERE voided_at IS NULL AND created_at > NOW() - INTERVAL '30 days') AS "stamps30d",
            (SELECT COUNT(*)::int FROM reward_redemptions WHERE created_at > NOW() - INTERVAL '30 days') AS "redemptions30d"`
  );
  return json({ activity: rows, totals: totals.rows[0] });
}

// ---------- Router ----------

export default async (req: Request, _context: Context) => {
  const { pathname } = new URL(req.url);
  const method = req.method.toUpperCase();
  let m: RegExpMatchArray | null;

  try {
    if (pathname === "/api/rewards/config" && method === "GET") return json(publicConfig());
    if (pathname === "/api/rewards/me" && method === "GET") return await getMe(req);
    if (pathname === "/api/rewards/me" && method === "POST") return await saveMe(req);

    if (pathname === "/api/admin/me" && method === "GET") return await staffMe(req);
    if (pathname === "/api/admin/members" && method === "GET") return await searchMembers(req);
    if (pathname === "/api/admin/activity" && method === "GET") return await recentActivity(req);
    if ((m = pathname.match(/^\/api\/admin\/members\/(\d+)$/)) && method === "GET") {
      return await getMemberForStaff(req, Number(m[1]));
    }
    if ((m = pathname.match(/^\/api\/admin\/members\/(\d+)\/stamps$/)) && method === "POST") {
      return await addStamp(req, Number(m[1]));
    }
    if ((m = pathname.match(/^\/api\/admin\/members\/(\d+)\/redeem$/)) && method === "POST") {
      return await redeemReward(req, Number(m[1]));
    }
    if ((m = pathname.match(/^\/api\/admin\/stamps\/(\d+)\/void$/)) && method === "POST") {
      return await voidStamp(req, Number(m[1]));
    }
    return json({ error: "Not found" }, 404);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message, code: err.code }, err.status);
    console.error("Rewards API error", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
};

export const config: Config = {
  path: "/api/*",
};
