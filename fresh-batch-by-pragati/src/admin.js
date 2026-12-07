// Staff dashboard: look up Rewards Club members, add stamps for eligible
// purchases, redeem completed cards and void mistaken stamps. Every action is
// authorised server-side against the signed-in user's Identity roles.
import {
  $,
  api,
  authErrorMessage,
  esc,
  formatDate,
  formatPhone,
  getUser,
  login,
  logout,
  money,
  onAuthChange,
  processAuthCallback,
  renderStampCircles,
  requestPasswordRecovery,
  toast,
} from "./auth.js";

const app = $("adminApp");
let config = { stampsRequired: 6, minPurchase: 0 };
let staff = null;
let selectedId = null;
let activityRefreshTimer = null;
let activityInitialised = false;
let seenNewMemberIds = new Set();

function setBusy(form, busy) {
  form.querySelectorAll("button, input, textarea").forEach((el) => (el.disabled = busy));
}
function showFormError(form, message) {
  const el = form.querySelector(".form-error");
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
}

// ---------- Auth states ----------

function renderLogin(notice = "") {
  $("adminUser").innerHTML = "";
  app.innerHTML = `
    <div class="panel login-panel">
      <p class="eyebrow">STAFF ONLY</p>
      <h1>Rewards Club dashboard</h1>
      <p class="muted">Sign in with your Fresh Batch staff account to add stamps and redeem rewards.</p>
      ${notice ? `<div class="notice">${esc(notice)}</div>` : ""}
      <form class="auth-form" id="staffLogin" novalidate>
        <label class="field"><span>Email</span><input name="email" type="email" required autocomplete="email"></label>
        <label class="field"><span>Password</span><input name="password" type="password" required autocomplete="current-password"></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="button primary full" type="submit">Sign in</button>
        <button class="text-button" type="button" id="forgot">Forgot password?</button>
      </form>
    </div>`;
  const form = $("staffLogin");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { email, password } = Object.fromEntries(new FormData(form));
    if (!email || !password) return showFormError(form, "Enter your email and password.");
    setBusy(form, true);
    try {
      await login(String(email).trim(), String(password));
      await boot();
    } catch (err) {
      showFormError(form, authErrorMessage(err));
      setBusy(form, false);
    }
  });
  $("forgot").onclick = async () => {
    const email = String(new FormData(form).get("email") || "").trim();
    if (!email) return showFormError(form, "Enter your email first.");
    try {
      await requestPasswordRecovery(email);
      renderLogin(`If an account exists for ${email}, a reset link is on its way.`);
    } catch (err) {
      showFormError(form, authErrorMessage(err));
    }
  };
}

function renderNoAccess(email) {
  $("adminUser").innerHTML = `<span>${esc(email)}</span><button class="text-button" id="signOut">Sign out</button>`;
  $("signOut").onclick = signOut;
  app.innerHTML = `
    <div class="panel login-panel">
      <p class="eyebrow">ACCESS NEEDED</p>
      <h1>This account isn't set up for staff access</h1>
      <p class="muted">You're signed in as <b>${esc(email)}</b>, but only accounts with the <b>admin</b> or <b>staff</b> role can manage stamps. Ask the owner to add the role to your account, then sign out and back in.</p>
      <a class="button outline" href="/rewards">Go to my Rewards card</a>
    </div>`;
}

async function signOut() {
  await logout().catch(() => {});
  if (activityRefreshTimer) clearInterval(activityRefreshTimer);
  activityRefreshTimer = null;
  activityInitialised = false;
  seenNewMemberIds = new Set();
  staff = null;
  selectedId = null;
  renderLogin("You have been signed out.");
}

// ---------- Dashboard ----------

function renderDashboard() {
  $("adminUser").innerHTML = `<span>${esc(staff.email)}</span><span class="badge">${esc(staff.roles.includes("admin") ? "Admin" : "Staff")}</span><button class="text-button" id="signOut">Sign out</button>`;
  $("signOut").onclick = signOut;
  app.innerHTML = `
    <div class="admin-stats" id="adminStats"></div>
    <section class="admin-grid">
      <div class="admin-col">
        <div class="panel">
          <h2>Find a member</h2>
          <form id="searchForm" class="search-row" role="search">
            <input name="q" id="searchInput" placeholder="Member code, mobile number or name" autocomplete="off" aria-label="Search members">
            <button class="button primary" type="submit">Search</button>
          </form>
          <ul class="member-results" id="memberResults"><li class="muted">Loading members…</li></ul>
        </div>
        <div class="panel">
          <h2>Recent activity</h2>
          <ul class="activity-list" id="activityList"><li class="muted">Loading…</li></ul>
        </div>
      </div>
      <div class="panel member-panel" id="memberPanel">
        <div class="empty-state"><span>♡</span><p>Search for a member and select them to add a stamp.</p></div>
      </div>
    </section>`;

  $("searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    search($("searchInput").value, { autoOpen: true });
  });
  $("memberResults").addEventListener("click", (e) => {
    const b = e.target.closest("[data-member]");
    if (b) openMember(Number(b.dataset.member));
  });
  $("activityList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-member]");
    if (b) openMember(Number(b.dataset.member));
  });
  search("");
  loadActivity();
  if (activityRefreshTimer) clearInterval(activityRefreshTimer);
  activityRefreshTimer = window.setInterval(() => loadActivity(), 45000);
}

async function search(q, { autoOpen = false } = {}) {
  const list = $("memberResults");
  list.innerHTML = `<li class="muted">Searching…</li>`;
  try {
    const { members } = await api(`/api/admin/members?q=${encodeURIComponent(q.trim())}`);
    if (!members.length) {
      list.innerHTML = `<li class="muted">${q ? "No members match that search." : "No members have joined yet."}</li>`;
      return;
    }
    list.innerHTML = members
      .map(
        (m) => `<li><button class="member-row ${m.id === selectedId ? "active" : ""}" data-member="${m.id}">
          <span><b>${esc(m.fullName)}</b><small>${esc(m.memberCode)} · ${esc(formatPhone(m.phone))}</small></span>
          <span class="mini-count ${m.activeStamps >= config.stampsRequired ? "complete" : ""}">${m.activeStamps}/${config.stampsRequired}</span>
        </button></li>`
      )
      .join("");
    if (autoOpen && members.length === 1 && q.trim()) openMember(members[0].id);
  } catch (err) {
    list.innerHTML = `<li class="notice error">${esc(err.message)}</li>`;
  }
}

async function loadActivity() {
  try {
    const { activity, totals } = await api("/api/admin/activity");
    $("adminStats").innerHTML = `
      <div><b>${totals.members}</b><small>Members</small></div>
      <div><b>${totals.newMembers30d ?? 0}</b><small>New members (30 days)</small></div>
      <div><b>${totals.stamps30d}</b><small>Stamps (30 days)</small></div>
      <div><b>${totals.redemptions30d}</b><small>Rewards redeemed (30 days)</small></div>`;
    const joined = activity.filter((item) => item.type === "member_joined");
    const unseen = joined.filter((item) => !seenNewMemberIds.has(String(item.id)));
    if (activityInitialised && unseen.length) toast(`New Rewards Club member: ${unseen[0].memberName}`);
    if (!activityInitialised) {
      const recent = joined.filter((item) => Date.now() - new Date(item.createdAt).getTime() < 10 * 60 * 1000);
      if (recent.length) toast(`New Rewards Club member: ${recent[0].memberName}`);
    }
    joined.forEach((item) => seenNewMemberIds.add(String(item.id)));
    activityInitialised = true;
    $("activityList").innerHTML = activity.length
      ? activity.map((a) => {
          if (a.type === "member_joined") return `<li><button class="activity-row" data-member="${a.memberId}">
            <span class="history-icon">✦</span>
            <span><b>New member joined: ${esc(a.memberName)}</b> <small>${esc(a.memberCode)}</small><br>
            <small>Mobile verified · ${esc(formatPhone(a.phone))}</small></span>
            <time>${formatDate(a.createdAt)}</time></button></li>`;
          return `<li><button class="activity-row" data-member="${a.memberId}">
            <span class="history-icon">${a.type === "redemption" ? "★" : "♥"}</span>
            <span><b>${esc(a.memberName)}</b> <small>${esc(a.memberCode)}</small><br>
            <small>${a.type === "redemption" ? "Reward redeemed" : `Stamp · ${money(a.purchaseAmount)}`}${a.voidedAt ? " · removed" : ""} · by ${esc(a.staffEmail)}</small></span>
            <time>${formatDate(a.createdAt)}</time></button></li>`;
        }).join("")
      : `<li class="muted">No new members, stamps or redemptions yet.</li>`;
  } catch (err) {
    $("activityList").innerHTML = `<li class="notice error">${esc(err.message)}</li>`;
  }
}

async function openMember(id) {
  selectedId = id;
  document.querySelectorAll(".member-row").forEach((b) => b.classList.toggle("active", Number(b.dataset.member) === id));
  const panel = $("memberPanel");
  panel.innerHTML = `<p class="muted">Loading member…</p>`;
  try {
    renderMember(await api(`/api/admin/members/${id}`));
    if (window.innerWidth < 900) panel.scrollIntoView({ behavior: "smooth" });
  } catch (err) {
    panel.innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
  }
}

function historyRow(h) {
  if (h.type === "redemption") {
    return `<tr class="row-redeemed"><td>${formatDate(h.createdAt)}</td><td>★ Reward redeemed</td><td>${esc(h.rewardNote || "—")}</td><td>${esc(h.staffEmail)}</td><td></td></tr>`;
  }
  const status = h.voidedAt
    ? `<span class="badge muted-badge" title="${esc(h.voidReason)}">Removed</span>`
    : h.redemptionId
      ? `<span class="badge">Redeemed</span>`
      : `<button class="text-button danger" data-void="${h.id}">Remove</button>`;
  const details = [money(h.purchaseAmount), h.billReference ? `Bill ${esc(h.billReference)}` : "", h.note ? esc(h.note) : ""]
    .filter(Boolean)
    .join(" · ");
  const voidInfo = h.voidedAt ? `<br><small>Removed by ${esc(h.voidedBy)}: ${esc(h.voidReason)}</small>` : "";
  return `<tr class="${h.voidedAt ? "row-voided" : ""}"><td>${formatDate(h.createdAt)}</td><td>♥ Stamp</td><td>${details}${voidInfo}</td><td>${esc(h.staffEmail)}</td><td>${status}</td></tr>`;
}

function renderMember({ member: m, history, config: c }) {
  if (c) config = c;
  const panel = $("memberPanel");
  const required = config.stampsRequired;
  const complete = m.activeStamps >= required;
  const isSelf = staff && m.identityId && m.identityId === staff.id;
  const minAttr = config.minPurchase > 0 ? config.minPurchase : 1;

  panel.innerHTML = `
    <div class="member-head">
      <div>
        <p class="eyebrow">MEMBER</p>
        <h2>${esc(m.fullName)}</h2>
        <p class="member-meta"><b class="member-code small">${esc(m.memberCode)}</b>
          <a href="https://wa.me/${esc(m.phone)}" target="_blank" rel="noopener">${esc(formatPhone(m.phone))}</a><br>
          <small>Joined ${formatDate(m.createdAt)} · ${m.lifetimeStamps} stamps earned · ${m.rewardsRedeemed} rewards redeemed</small></p>
      </div>
    </div>
    <div class="stamp-card compact">
      <div class="stamp-card-top"><span>CURRENT CARD</span><span>${Math.min(m.activeStamps, required)} / ${required} STAMPS</span></div>
      <div class="stamps" id="adminStamps"></div>
      <div class="stamp-footer"><b>${complete ? "Card complete — reward can be redeemed." : `${required - m.activeStamps} more to go.`}</b></div>
    </div>
    ${
      isSelf
        ? `<div class="notice">This is your own card. Another team member needs to add stamps or redeem rewards for you.</div>`
        : complete
          ? `<form class="auth-form action-form" id="redeemForm">
          <h3>Redeem reward</h3>
          <p class="muted">Hand over the reward, then record it here. This closes the current card and starts a new one.</p>
          <label class="field"><span>Reward given (optional)</span><input name="rewardNote" maxlength="200" placeholder="e.g. Free cinnamon roll"></label>
          <p class="form-error" role="alert" hidden></p>
          <button class="button primary" type="submit">Redeem reward &amp; start new card</button>
        </form>`
          : `<form class="auth-form action-form" id="stampForm" novalidate>
          <h3>Add a stamp</h3>
          <p class="muted">Record one stamp per eligible purchase${config.minPurchase > 0 ? ` (minimum bill ${money(config.minPurchase)})` : ""}.</p>
          <div class="grid-form two">
            <label class="field"><span>Bill amount (₹)</span><input name="purchaseAmount" type="number" inputmode="decimal" min="${minAttr}" step="0.01" required placeholder="e.g. 320"></label>
            <label class="field"><span>Bill / order reference (optional)</span><input name="billReference" maxlength="60" placeholder="e.g. INV-1042"></label>
          </div>
          <label class="field"><span>Note (optional)</span><input name="note" maxlength="200" placeholder="e.g. 2 cinnamon rolls + cold brew"></label>
          <label class="check"><input type="checkbox" name="confirmEligible" required> I've checked this purchase and it meets the Rewards Club criteria.</label>
          <p class="form-error" role="alert" hidden></p>
          <button class="button primary" type="submit">Add stamp</button>
        </form>`
    }
    <h3 class="panel-title">Stamp history</h3>
    ${
      history.length
        ? `<div class="table-wrap"><table class="history-table"><thead><tr><th>Date</th><th>Entry</th><th>Details</th><th>By</th><th></th></tr></thead><tbody>${history.map(historyRow).join("")}</tbody></table></div>`
        : `<p class="muted">No activity yet.</p>`
    }`;

  renderStampCircles($("adminStamps"), Math.min(m.activeStamps, required), required);

  const stampForm = $("stampForm");
  stampForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(stampForm);
    const body = {
      purchaseAmount: Number(fd.get("purchaseAmount")),
      billReference: String(fd.get("billReference") || ""),
      note: String(fd.get("note") || ""),
      confirmEligible: fd.get("confirmEligible") === "on",
    };
    if (!(body.purchaseAmount > 0)) return showFormError(stampForm, "Enter the bill amount.");
    if (config.minPurchase > 0 && body.purchaseAmount < config.minPurchase) {
      return showFormError(stampForm, `This purchase is below the ${money(config.minPurchase)} minimum and doesn't earn a stamp.`);
    }
    if (!body.confirmEligible) return showFormError(stampForm, "Tick the box to confirm the purchase qualifies.");
    showFormError(stampForm, "");
    setBusy(stampForm, true);
    try {
      let result;
      try {
        result = await api(`/api/admin/members/${m.id}/stamps`, { method: "POST", body });
      } catch (err) {
        if (err.code === "recent_stamp" && confirm(`${err.message}\n\nAdd another stamp for a separate purchase?`)) {
          result = await api(`/api/admin/members/${m.id}/stamps`, { method: "POST", body: { ...body, allowRepeat: true } });
        } else throw err;
      }
      toast(`Stamp added for ${m.fullName}`);
      renderMember(result);
      refreshLists();
    } catch (err) {
      showFormError(stampForm, err.message);
      setBusy(stampForm, false);
    }
  });

  const redeemForm = $("redeemForm");
  redeemForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!confirm(`Redeem ${m.fullName}'s reward and start a new card?`)) return;
    setBusy(redeemForm, true);
    try {
      const result = await api(`/api/admin/members/${m.id}/redeem`, {
        method: "POST",
        body: { rewardNote: String(new FormData(redeemForm).get("rewardNote") || "") },
      });
      toast("Reward redeemed — new card started");
      renderMember(result);
      refreshLists();
    } catch (err) {
      showFormError(redeemForm, err.message);
      setBusy(redeemForm, false);
    }
  });

  panel.querySelectorAll("[data-void]").forEach((b) =>
    b.addEventListener("click", async () => {
      const reason = prompt("Why is this stamp being removed? (e.g. added by mistake)");
      if (reason === null) return;
      try {
        const result = await api(`/api/admin/stamps/${b.dataset.void}/void`, { method: "POST", body: { reason } });
        toast("Stamp removed");
        renderMember(result);
        refreshLists();
      } catch (err) {
        toast(err.message);
      }
    })
  );
}

function refreshLists() {
  search($("searchInput")?.value || "");
  loadActivity();
}

// ---------- Boot ----------

async function boot() {
  const user = await getUser();
  if (!user) return renderLogin();
  try {
    staff = await api("/api/admin/me");
    if (staff.config) config = staff.config;
    renderDashboard();
  } catch (err) {
    if (err.status === 403) return renderNoAccess(user.email);
    if (err.status === 401) {
      await logout().catch(() => {});
      return renderLogin("Your session has expired. Please sign in again.");
    }
    app.innerHTML = `<div class="panel"><div class="notice error">${esc(err.message)}</div></div>`;
  }
}

(async () => {
  await processAuthCallback(boot);
  await boot();
})();
onAuthChange((event) => {
  if (event === "logout") renderLogin();
});
