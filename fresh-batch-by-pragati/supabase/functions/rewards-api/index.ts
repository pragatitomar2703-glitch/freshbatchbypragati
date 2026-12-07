import { createClient, type User } from "npm:@supabase/supabase-js@2.95.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SECRET_KEYS = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"); }
  catch { return {}; }
})();
const SERVICE_KEY = SECRET_KEYS.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MIN_PURCHASE = Math.max(0, Number(Deno.env.get("REWARDS_MIN_PURCHASE") ?? 0) || 0);
const STAMPS_REQUIRED = 6;
const headers = {
  // The production site uses the apex domain; www is redirected to apex by GitHub Pages.
  "Access-Control-Allow-Origin": "https://thefreshbatchbypragati.com",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
const db = SUPABASE_URL && SERVICE_KEY ? createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
}) : null;

class HttpError extends Error {
  status: number; code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message); this.status = status; this.code = code;
  }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...headers, "Content-Type": "application/json" },
});
type AppUser = User & { roles: string[]; name: string; phone: string };
const clean = (v: unknown, n: number) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "";
function phoneNumber(v: unknown) {
  let d = String(v ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = "91" + d;
  if (d.length < 11 || d.length > 15) throw new HttpError(422, "Please enter a valid mobile number, e.g. 98765 43210.");
  return d;
}
function memberCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "FB-";
  for (let i = 0; i < 6; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}
function routeUrl(req: Request) {
  const route = new URL(req.url).searchParams.get("route") || "/api/rewards/config";
  if (!route.startsWith("/") || route.startsWith("//")) throw new HttpError(400, "Invalid API route.");
  return new URL(route, "https://freshbatch.internal");
}
async function userFromRequest(req: Request): Promise<AppUser> {
  if (!db) throw new HttpError(500, "Rewards service is not configured.");
  const token = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) throw new HttpError(401, "Please sign in to continue.");
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Your session has expired. Please sign in again.");
  const u = data.user;
  return {
    ...u,
    roles: Array.isArray(u.app_metadata?.roles) ? u.app_metadata.roles.map(String) : [],
    name: String(u.user_metadata?.full_name ?? ""),
    phone: String(u.user_metadata?.phone ?? ""),
  };
}
async function staffFromRequest(req: Request) {
  const u = await userFromRequest(req);
  if (!u.roles.some((r) => r === "admin" || r === "staff")) {
    throw new HttpError(403, "Only Fresh Batch staff can do this.");
  }
  return u;
}
const config = () => ({ stampsRequired: STAMPS_REQUIRED, minPurchase: MIN_PURCHASE });

async function memberRow(id: number) {
  const { data, error } = await db!.from("reward_members").select("*").eq("id", id).maybeSingle();
  if (error) throw error; return data;
}
async function memberByIdentity(id: string) {
  const { data, error } = await db!.from("reward_members").select("*").eq("identity_id", id).maybeSingle();
  if (error) throw error; return data;
}
async function counts(id: number) {
  const results = await Promise.all([
    db!.from("reward_stamps").select("id", { count: "exact", head: true }).eq("member_id", id).is("redemption_id", null).is("voided_at", null),
    db!.from("reward_stamps").select("id", { count: "exact", head: true }).eq("member_id", id).is("voided_at", null),
    db!.from("reward_redemptions").select("id", { count: "exact", head: true }).eq("member_id", id),
  ]);
  for (const r of results) if (r.error) throw r.error;
  return { active: results[0].count ?? 0, lifetime: results[1].count ?? 0, redeemed: results[2].count ?? 0 };
}
function memberView(r: any, c: any) {
  return {
    id: r.id, identityId: r.identity_id, fullName: r.full_name,
    phone: r.phone, memberCode: r.member_code, createdAt: r.created_at,
    activeStamps: c.active, lifetimeStamps: c.lifetime, rewardsRedeemed: c.redeemed,
  };
}
async function history(id: number, staff: boolean) {
  const [s, r] = await Promise.all([
    db!.from("reward_stamps").select("id,purchase_amount,bill_reference,note,created_at,redemption_id,voided_at,staff_email,voided_by_email,void_reason")
      .eq("member_id", id).order("created_at", { ascending: false }).limit(100),
    db!.from("reward_redemptions").select("id,reward_note,created_at,staff_email")
      .eq("member_id", id).order("created_at", { ascending: false }).limit(50),
  ]);
  if (s.error) throw s.error; if (r.error) throw r.error;
  const stamps = (s.data ?? []).filter((x: any) => staff || !x.voided_at).map((x: any) => ({
    id: x.id, type: "stamp", purchaseAmount: Number(x.purchase_amount),
    billReference: x.bill_reference, note: staff ? x.note : null,
    createdAt: x.created_at, redemptionId: x.redemption_id, voidedAt: x.voided_at,
    ...(staff ? { staffEmail: x.staff_email, voidedBy: x.voided_by_email, voidReason: x.void_reason } : {}),
  }));
  const redemptions = (r.data ?? []).map((x: any) => ({
    id: x.id, type: "redemption", rewardNote: x.reward_note, createdAt: x.created_at,
    ...(staff ? { staffEmail: x.staff_email } : {}),
  }));
  return [...stamps, ...redemptions].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
async function memberForStaff(id: number) {
  const row = await memberRow(id);
  if (!row) throw new HttpError(404, "Member not found.");
  const [c, h] = await Promise.all([counts(id), history(id, true)]);
  return { member: memberView(row, c), history: h, config: config() };
}
async function getMemberStaff(req: Request, id: number) {
  await staffFromRequest(req);
  return json(await memberForStaff(id));
}
async function getMe(req: Request) {
  const u = await userFromRequest(req);
  const row = await memberByIdentity(u.id);
  return json({
    user: { email: u.email ?? "", name: u.name, phone: u.phone, isStaff: u.roles.some((r) => r === "admin" || r === "staff") },
    member: row ? memberView(row, await counts(row.id)) : null,
    history: row ? await history(row.id, false) : [],
    config: config(),
  });
}
async function saveMe(req: Request) {
  const u = await userFromRequest(req);
  if (!u.phone || !u.phone_confirmed_at) throw new HttpError(403, "Please verify your mobile number by SMS before creating a Rewards Club account.");
  const b = await req.json().catch(() => { throw new HttpError(400, "Invalid request body."); });
  const name = clean(b?.fullName, 80);
  if (name.length < 2) throw new HttpError(422, "Please enter your name.");
  const phone = phoneNumber(u.phone);
  const { data: taken, error: te } = await db!.from("reward_members").select("identity_id").eq("phone", phone).maybeSingle();
  if (te) throw te;
  if (taken && taken.identity_id !== u.id) throw new HttpError(409, "This mobile number is already linked to another Rewards Club account. Please contact us.");
  const existing = await memberByIdentity(u.id);
  if (existing) {
    const { error } = await db!.from("reward_members").update({ full_name: name, phone, updated_at: new Date().toISOString() }).eq("identity_id", u.id);
    if (error?.code === "23505") throw new HttpError(409, "This mobile number is already linked to another Rewards Club account.");
    if (error) throw error;
  } else {
    let done = false;
    for (let i = 0; i < 5 && !done; i++) {
      const { error } = await db!.from("reward_members").insert({ identity_id: u.id, full_name: name, phone, member_code: memberCode() });
      if (!error) done = true;
      else if (error.code === "23505" && String(error.message).includes("member_code")) continue;
      else if (error.code === "23505") throw new HttpError(409, "This mobile number is already linked to another Rewards Club membership.");
      else throw error;
    }
    if (!done) throw new HttpError(500, "Could not create your membership. Please try again.");
  }
  return getMe(req);
}
async function adminMe(req: Request) {
  const u = await staffFromRequest(req);
  return json({ id: u.id, email: u.email ?? "", name: u.name, roles: u.roles, config: config() });
}
async function searchMembers(req: Request, route: URL) {
  await staffFromRequest(req);
  const q = clean(route.searchParams.get("q"), 80);
  if (!q) {
    const { data, error } = await db!.from("reward_members").select("*").order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    return json({ members: await Promise.all((data ?? []).map(async (r: any) => memberView(r, await counts(r.id)))) });
  }
  const text = q.replace(/[%_]/g, "\\$&");
  const tasks: PromiseLike<any>[] = [
    db!.from("reward_members").select("*").ilike("member_code", q.includes("-") ? q : "FB-" + q).limit(20),
    db!.from("reward_members").select("*").ilike("full_name", "%" + text + "%").limit(20),
  ];
  const digits = q.replace(/\D/g, "");
  if (digits.length >= 4) tasks.push(db!.from("reward_members").select("*").ilike("phone", "%" + digits + "%").limit(20));
  const results = await Promise.all(tasks);
  const found = new Map<number, any>();
  for (const result of results) {
    if (result.error) throw result.error;
    for (const row of result.data ?? []) found.set(row.id, row);
  }
  const rows = [...found.values()].sort((a, b) => a.full_name.localeCompare(b.full_name)).slice(0, 20);
  return json({ members: await Promise.all(rows.map(async (r) => memberView(r, await counts(r.id)))) });
}
function rpcFailure(e: any): HttpError | null {
  const detail = String(e?.details ?? ""), code = String(e?.code ?? "");
  if (detail === "recent_stamp") return new HttpError(409, e.message, "recent_stamp");
  if (detail === "self_stamp" || detail === "self_redeem" || code === "42501") return new HttpError(403, e.message);
  if (detail === "member_not_found") return new HttpError(404, "Member not found.");
  if (detail === "card_complete" || detail === "insufficient_stamps" || detail === "stamp_not_removable") return new HttpError(409, e.message);
  if (detail === "minimum_purchase" || detail === "invalid_amount" || detail === "reason_required") return new HttpError(422, e.message);
  if (code === "23505") return new HttpError(409, "This bill reference has already earned a stamp.");
  return null;
}
async function addStamp(req: Request, id: number) {
  const u = await staffFromRequest(req);
  const b = await req.json().catch(() => { throw new HttpError(400, "Invalid request body."); });
  if (b?.confirmEligible !== true) throw new HttpError(422, "Confirm that the purchase meets the Rewards Club criteria before adding a stamp.");
  const amount = Number(b.purchaseAmount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) throw new HttpError(422, "Enter the bill amount for this purchase.");
  const { error } = await db!.rpc("add_reward_stamp", {
    p_member_id: id, p_purchase_amount: amount, p_bill_reference: clean(b.billReference, 60),
    p_note: clean(b.note, 200), p_staff_identity_id: u.id, p_staff_email: u.email ?? "",
    p_allow_repeat: b.allowRepeat === true, p_min_purchase: MIN_PURCHASE,
  });
  if (error) throw rpcFailure(error) ?? error;
  return json(await memberForStaff(id));
}
async function redeem(req: Request, id: number) {
  const u = await staffFromRequest(req);
  const b = await req.json().catch(() => { throw new HttpError(400, "Invalid request body."); });
  const { error } = await db!.rpc("redeem_reward_card", {
    p_member_id: id, p_reward_note: clean(b?.rewardNote, 200),
    p_staff_identity_id: u.id, p_staff_email: u.email ?? "",
  });
  if (error) throw rpcFailure(error) ?? error;
  return json(await memberForStaff(id));
}
async function voidStamp(req: Request, id: number) {
  const u = await staffFromRequest(req);
  const b = await req.json().catch(() => { throw new HttpError(400, "Invalid request body."); });
  const { error } = await db!.rpc("void_reward_stamp", {
    p_stamp_id: id, p_staff_email: u.email ?? "", p_reason: clean(b?.reason, 200),
  });
  if (error) throw rpcFailure(error) ?? error;
  const { data, error: lookupError } = await db!.from("reward_stamps").select("member_id").eq("id", id).single();
  if (lookupError) throw lookupError;
  return json(await memberForStaff(data.member_id));
}
async function recentActivity(req: Request) {
  await staffFromRequest(req);
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const results = await Promise.all([
    db!.from("reward_stamps").select("id,member_id,purchase_amount,staff_email,created_at,voided_at").order("created_at", { ascending: false }).limit(30),
    db!.from("reward_redemptions").select("id,member_id,reward_note,staff_email,created_at").order("created_at", { ascending: false }).limit(30),
    db!.from("reward_members").select("id", { count: "exact", head: true }),
    db!.from("reward_stamps").select("id", { count: "exact", head: true }).is("voided_at", null).gt("created_at", since),
    db!.from("reward_redemptions").select("id", { count: "exact", head: true }).gt("created_at", since),
    db!.from("reward_members").select("id,full_name,phone,member_code,created_at", { count: "exact" }).gt("created_at", since).order("created_at", { ascending: false }).limit(30),
  ]);
  for (const result of results) if (result.error) throw result.error;
  const ids = [...new Set([
    ...(results[0].data ?? []).map((x: any) => x.member_id),
    ...(results[1].data ?? []).map((x: any) => x.member_id),
    ...(results[5].data ?? []).map((x: any) => x.id),
  ])];
  const map = new Map<number, any>();
  if (ids.length) {
    const { data, error } = await db!.from("reward_members").select("id,full_name,member_code,phone").in("id", ids);
    if (error) throw error;
    for (const row of data ?? []) map.set(row.id, row);
  }
  const activity = [
    ...(results[0].data ?? []).map((x: any) => ({
      type: "stamp", id: x.id, createdAt: x.created_at, purchaseAmount: Number(x.purchase_amount),
      staffEmail: x.staff_email, voidedAt: x.voided_at, memberId: x.member_id,
      memberName: map.get(x.member_id)?.full_name ?? "Member", memberCode: map.get(x.member_id)?.member_code ?? "",
    })),
    ...(results[1].data ?? []).map((x: any) => ({
      type: "redemption", id: x.id, createdAt: x.created_at, purchaseAmount: null,
      staffEmail: x.staff_email, voidedAt: null, memberId: x.member_id,
      memberName: map.get(x.member_id)?.full_name ?? "Member", memberCode: map.get(x.member_id)?.member_code ?? "",
    })),
    ...(results[5].data ?? []).map((x: any) => ({
      type: "member_joined", id: x.id, memberId: x.id, createdAt: x.created_at,
      memberName: x.full_name, memberCode: x.member_code, phone: x.phone,
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 30);
  return json({
    activity,
    totals: {
      members: results[2].count ?? 0,
      stamps30d: results[3].count ?? 0,
      redemptions30d: results[4].count ?? 0,
      newMembers30d: results[5].count ?? 0,
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (!db) return json({ error: "Rewards service is not configured." }, 500);
  try {
    const route = routeUrl(req), path = route.pathname, method = req.method.toUpperCase();
    let m: RegExpMatchArray | null;
    if (path === "/api/rewards/config" && method === "GET") return json(config());
    if (path === "/api/rewards/me" && method === "GET") return await getMe(req);
    if (path === "/api/rewards/me" && method === "POST") return await saveMe(req);
    if (path === "/api/admin/me" && method === "GET") return await adminMe(req);
    if (path === "/api/admin/members" && method === "GET") return await searchMembers(req, route);
    if (path === "/api/admin/activity" && method === "GET") return await recentActivity(req);
    if ((m = path.match(/^\/api\/admin\/members\/(\d+)$/)) && method === "GET") return await getMemberStaff(req, Number(m[1]));
    if ((m = path.match(/^\/api\/admin\/members\/(\d+)\/stamps$/)) && method === "POST") return await addStamp(req, Number(m[1]));
    if ((m = path.match(/^\/api\/admin\/members\/(\d+)\/redeem$/)) && method === "POST") return await redeem(req, Number(m[1]));
    if ((m = path.match(/^\/api\/admin\/stamps\/(\d+)\/void$/)) && method === "POST") return await voidStamp(req, Number(m[1]));
    return json({ error: "Not found" }, 404);
  } catch (e: any) {
    if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status);
    console.error("Rewards API error", e?.message ?? e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});