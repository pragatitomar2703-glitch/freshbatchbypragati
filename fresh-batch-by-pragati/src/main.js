import { $, api, authErrorMessage, esc, formatDate, formatPhone, getUser, logout, money, normalizePhoneForAuth, onAuthChange, renderStampCircles, sendPhoneOtp, toast, verifyPhoneOtp } from "./auth.js";

const PHONE = "917709553595";
const products = [
  {id:"cinnamon-roll",name:"Cinnamon Roll",category:"Bakery",price:160,icon:"🥐",desc:"Soft, warmly spiced and finished with a sweet glaze."},
  {id:"cheesecake",name:"Cheesecake",category:"Bakery",price:220,icon:"🍰",desc:"A creamy, indulgent cheesecake slice. Ask for today's flavour."},
  {id:"tea-cake",name:"Tea Cakes",category:"Bakery",price:180,icon:"🧁",desc:"A comforting little treat to enjoy with your tea or coffee."},
  {id:"protein-salad",name:"Protein Salad",category:"Salads",price:190,icon:"🥗",desc:"A fresh, satisfying bowl. Ask about today's ingredients."},
  {id:"smoothie",name:"Smoothies & Juices",category:"Beverages",price:150,icon:"🥤",desc:"Refreshing blends made for a bright, happy day."},
  {id:"cold-brew",name:"Cold Brew & Coffee",category:"Beverages",price:140,icon:"☕",desc:"A chilled or classic coffee pick-me-up."}
];
// The cart is kept in this browser (localStorage) so it follows the visitor
// from page to page. Only known product ids and whole quantities are restored.
const CART_KEY = "freshbatch-cart";
const productById = (id) => products.find((p) => p.id === id);
function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY) || "{}");
    return Object.fromEntries(
      Object.entries(saved).filter(([id, q]) => productById(id) && Number.isInteger(q) && q >= (productById(id).minOrder || 1) && q < 100)
    );
  } catch {
    return {};
  }
}
let cart = loadCart();
function saveCart() {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch {
    // storage unavailable (private mode): the cart still works on this page
  }
}

function renderProducts(filter="All"){
  const grid=$("productGrid"); if(!grid) return;
  grid.innerHTML=products.filter(p=>filter==="All"||p.category===filter).map(p=>`
    <article class="product-card"><div class="product-icon">${p.icon}</div><span class="category">${p.category}</span><h3>${p.name}</h3><p>${p.desc}</p><div class="product-bottom"><strong>${money(p.price)}</strong><button class="add-button" data-add="${p.id}">+ Add</button></div></article>`).join("");
}
function addToCart(id){const min=productById(id)?.minOrder||1;cart[id]=Math.max(min,(cart[id]||0)+1);saveCart();renderCart();toast(min>1&&cart[id]===min?"Minimum order of 2 added":"Added to your pre-order")}
function renderCart(){
  const entries=Object.entries(cart).filter(([_,q])=>q>0);
  $("cartCount").textContent=entries.reduce((s,[_,q])=>s+q,0);
  if(!entries.length){$("cartItems").innerHTML='<p class="empty-cart">Your basket is waiting for something fresh.</p>';$("cartTotal").textContent=money(0);return}
  $("cartItems").innerHTML=entries.map(([id,q])=>{const p=productById(id);return `<div class="cart-row"><div><b>${p.name}</b><small>${money(p.price)} each</small></div><div class="qty-controls"><button data-qty="${id}" data-delta="-1" aria-label="Remove one ${p.name}">−</button><b>${q}</b><button data-qty="${id}" data-delta="1" aria-label="Add one ${p.name}">+</button></div></div>`}).join("");
  $("cartTotal").textContent=money(entries.reduce((s,[id,q])=>s+productById(id).price*q,0));
}
function openCart(){ $("cartDrawer").classList.add("open");$("cartBackdrop").classList.add("show") }
function closeCart(){ $("cartDrawer").classList.remove("open");$("cartBackdrop").classList.remove("show") }
$("productGrid")?.addEventListener("click",e=>{const b=e.target.closest("[data-add]");if(b)addToCart(b.dataset.add)});
$("cartItems").addEventListener("click",e=>{const b=e.target.closest("[data-qty]");if(!b)return;const id=b.dataset.qty;const min=productById(id)?.minOrder||1;const next=(cart[id]||0)+Number(b.dataset.delta);if(next<min)delete cart[id];else cart[id]=next;saveCart();renderCart()});
$("filters")?.addEventListener("click",e=>{const b=e.target.closest("[data-filter]");if(!b)return;document.querySelectorAll(".filter").forEach(x=>x.classList.toggle("active",x===b));renderProducts(b.dataset.filter)});
$("openCart").onclick=openCart;$("closeCart").onclick=closeCart;$("cartBackdrop").onclick=closeCart;
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeCart()});
// Keep other open tabs in sync.
window.addEventListener("storage",e=>{if(e.key===CART_KEY){cart=loadCart();renderCart()}});
$("whatsappOrder").onclick=()=>{const entries=Object.entries(cart).filter(([_,q])=>q>0);if(!entries.length){toast("Add an item before sending your pre-order");return}
  const lines=entries.map(([id,q])=>{const p=productById(id);return `• ${p.name} x ${q} — ${money(p.price*q)}`});
  const total=entries.reduce((s,[id,q])=>s+productById(id).price*q,0);
  const msg=`Hello The Fresh Batch by Pragati! I'd like to place a pre-order:\n\n${lines.join("\n")}\n\nEstimated total: ${money(total)}\n\nPlease confirm availability, final price and pickup/delivery details.`;
  window.open(`https://wa.me/${PHONE}?text=${encodeURIComponent(msg)}`,"_blank","noopener");};
$("menuToggle").onclick=()=>{const open=$("mainNav").classList.toggle("open");$("menuToggle").setAttribute("aria-expanded",String(open))};
document.querySelectorAll("#mainNav a").forEach(a=>a.addEventListener("click",()=>$("mainNav").classList.remove("open")));
$("year").textContent=new Date().getFullYear();

renderProducts();
renderCart();

// ---------- Rewards Club (Netlify Identity + server-side stamp ledger) ----------

let rewardsConfig = { stampsRequired: 6, minPurchase: 0 };
let authTab = "join";
let autoProfileTried = false;
const panel = $("rewardsPanel");

function applyConfig() {
  document.querySelectorAll(".stamps-required").forEach((el) => (el.textContent = rewardsConfig.stampsRequired));
  $("minPurchaseNote").textContent =
    rewardsConfig.minPurchase > 0 ? ` (minimum bill ${money(rewardsConfig.minPurchase)})` : "";
}

function renderCard(member) {
  const required = rewardsConfig.stampsRequired;
  const count = member ? Math.min(member.activeStamps, required) : 0;
  renderStampCircles($("stamps"), count, required);
  $("stampStatus").textContent = `${count} / ${required} STAMPS`;
  if (!member) {
    $("stampMessage").textContent = "Join the club to start collecting!";
    $("memberCodeLine").textContent = "Freshness in every bite · Happiness in every sip";
    return;
  }
  const left = required - count;
  $("stampMessage").textContent =
    left <= 0 ? "Card complete! Ask our team to redeem your reward." : `${left} more stamp${left === 1 ? "" : "s"} to your next treat!`;
  $("memberCodeLine").innerHTML = `Member code <b class="member-code-inline">${esc(member.memberCode)}</b>`;
}

function setBusy(form, busy) {
  form.querySelectorAll("button, input").forEach((el) => (el.disabled = busy));
}

function showFormError(form, message) {
  const el = form.querySelector(".form-error");
  el.textContent = message;
  el.hidden = !message;
}

function renderOtpForm(phone, purpose, fullName = "") {
  const formTitle = purpose === "join" ? "Join the Rewards Club" : "Sign in to the Rewards Club";
  panel.innerHTML = `
    <div class="auth-tabs" role="tablist">
      <button role="tab" data-tab="join" aria-selected="false">Join the club</button>
      <button role="tab" data-tab="signin" aria-selected="false">Sign in</button>
    </div>
    <div class="auth-form">
      <h3 class="panel-title">Verify your mobile number</h3>
      <p class="muted">Enter the 6-digit SMS code sent to <b>${esc(formatPhone(phone))}</b>.</p>
      <form class="grid-form" id="otpForm" novalidate>
        <label class="field"><span>6-digit OTP</span><input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="Enter verification code"></label>
        <p class="form-error" role="alert" hidden></p>
        <button class="button primary" type="submit">${formTitle}</button>
      </form>
      <div class="form-actions">
        <button class="text-button" type="button" id="resendOtp">Resend code</button>
        <button class="text-button" type="button" id="changePhone">Use a different number</button>
      </div>
    </div>
    <p class="rewards-footnote">Your verified mobile number secures your Rewards Club account. Stamps are only added by Fresh Batch staff.</p>`;
  panel.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    authTab = b.dataset.tab;
    renderSignedOut();
  }));
  const form = $("otpForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = String(new FormData(form).get("code") || "").trim();
    if (!/^\d{6}$/.test(code)) return showFormError(form, "Enter the 6-digit verification code.");
    setBusy(form, true);
    showFormError(form, "");
    try {
      await verifyPhoneOtp(phone, code);
      toast(purpose === "join" ? "Mobile verified — welcome to the Rewards Club!" : "Signed in successfully");
      await refreshRewards();
      $("rewards")?.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      showFormError(form, authErrorMessage(err));
      setBusy(form, false);
    }
  });
  $("resendOtp").onclick = async () => {
    try {
      await sendPhoneOtp(phone, {
        createUser: purpose === "join",
        metadata: purpose === "join" ? { full_name: fullName, phone } : {},
      });
      toast("A new verification code has been sent.");
    } catch (err) {
      showFormError(form, authErrorMessage(err));
    }
  };
  $("changePhone").onclick = () => renderSignedOut();
}

function renderSignedOut(notice = "") {
  renderCard(null);
  panel.innerHTML = `
    ${notice ? `<div class="notice">${esc(notice)}</div>` : ""}
    <div class="auth-tabs" role="tablist">
      <button role="tab" data-tab="join" aria-selected="${authTab === "join"}">Join the club</button>
      <button role="tab" data-tab="signin" aria-selected="${authTab === "signin"}">Sign in</button>
    </div>
    ${authTab === "join"
      ? `<form class="auth-form grid-form" id="joinForm" novalidate>
          <label class="field"><span>Your name</span><input name="name" required minlength="2" autocomplete="name" placeholder="Enter your name"></label>
          <label class="field"><span>Mobile number (WhatsApp)</span><input name="phone" type="tel" required inputmode="tel" autocomplete="tel" placeholder="+91 98765 43210"></label>
          <p class="form-error" role="alert" hidden></p>
          <button class="button primary" type="submit">Send OTP and join</button>
        </form>`
      : `<form class="auth-form grid-form" id="signinForm" novalidate>
          <label class="field"><span>Mobile number</span><input name="phone" type="tel" required inputmode="tel" autocomplete="tel" placeholder="+91 98765 43210"></label>
          <p class="form-error" role="alert" hidden></p>
          <button class="button primary" type="submit">Send sign-in OTP</button>
        </form>`}
    <p class="rewards-footnote">Your card is stored securely with your verified mobile number, so you can check it on any device. Stamps are only added by Fresh Batch staff.</p>`;

  panel.querySelectorAll("[data-tab]").forEach((b) =>
    b.addEventListener("click", () => {
      authTab = b.dataset.tab;
      renderSignedOut();
    })
  );

  const joinForm = $("joinForm");
  joinForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { name, phone } = Object.fromEntries(new FormData(joinForm));
    if (String(name).trim().length < 2) return showFormError(joinForm, "Please enter your name.");
    showFormError(joinForm, "");
    setBusy(joinForm, true);
    try {
      const normalizedPhone = normalizePhoneForAuth(phone);
      await sendPhoneOtp(normalizedPhone, {
        createUser: true,
        metadata: { full_name: String(name).trim(), phone: normalizedPhone },
      });
      toast("Verification code sent to your mobile.");
      renderOtpForm(normalizedPhone, "join", String(name).trim());
    } catch (err) {
      showFormError(joinForm, authErrorMessage(err));
      setBusy(joinForm, false);
    }
  });

  const signinForm = $("signinForm");
  signinForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { phone } = Object.fromEntries(new FormData(signinForm));
    if (!String(phone || "").trim()) return showFormError(signinForm, "Enter your mobile number.");
    showFormError(signinForm, "");
    setBusy(signinForm, true);
    try {
      const normalizedPhone = normalizePhoneForAuth(phone);
      await sendPhoneOtp(normalizedPhone, { createUser: false });
      toast("Sign-in code sent to your mobile.");
      renderOtpForm(normalizedPhone, "signin");
    } catch (err) {
      showFormError(signinForm, authErrorMessage(err));
      setBusy(signinForm, false);
    }
  });
}

function renderProfileForm(me, error = "") {
  renderCard(null);
  const hint = me?.user || {};
  panel.innerHTML = `
    <div class="member-bar"><span>Verified mobile: <b>${esc(formatPhone(hint.phone))}</b></span><span class="member-bar-actions">${hint.isStaff ? `<a class="text-link" href="/admin">Staff dashboard →</a>` : ""}<button class="text-button" id="signOut">Sign out</button></span></div>
    <h3 class="panel-title">Complete your membership</h3>
    <form class="auth-form grid-form" id="profileForm" novalidate>
      <label class="field"><span>Your name</span><input name="fullName" required minlength="2" value="${esc(hint.name)}" autocomplete="name"></label>
      <p class="muted">Your mobile number has already been verified by SMS.</p>
      <p class="form-error" role="alert" ${error ? "" : "hidden"}>${esc(error)}</p>
      <button class="button primary" type="submit">Activate my card</button>
    </form>`;
  $("signOut").onclick = signOut;
  const form = $("profileForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    setBusy(form, true);
    try {
      const updated = await api("/api/rewards/me", { method: "POST", body });
      toast("Your Rewards Club card is ready!");
      renderMember(updated);
    } catch (err) {
      showFormError(form, err.message);
      setBusy(form, false);
    }
  });
}

function historyItem(h) {
  if (h.type === "redemption") {
    return `<li class="history-item redeemed"><span class="history-icon">★</span><div><b>Reward redeemed</b>${h.rewardNote ? `<small>${esc(h.rewardNote)}</small>` : ""}</div><time>${formatDate(h.createdAt)}</time></li>`;
  }
  return `<li class="history-item"><span class="history-icon">♥</span><div><b>Stamp added</b><small>Purchase of ${money(h.purchaseAmount)}${h.billReference ? ` · Bill ${esc(h.billReference)}` : ""}</small></div><time>${formatDate(h.createdAt)}</time></li>`;
}

function renderMember(me) {
  const m = me.member;
  renderCard(m);
  const history = me.history || [];
  panel.innerHTML = `
    <div class="member-bar">
      <span>Signed in as <b>${esc(m.fullName)}</b> · ${esc(formatPhone(m.phone))}</span>
      <span class="member-bar-actions">${me.user?.isStaff ? `<a class="text-link" href="/admin">Staff dashboard →</a>` : ""}<button class="text-button" id="refreshCard">Refresh</button><button class="text-button" id="signOut">Sign out</button></span>
    </div>
    <div class="member-grid">
      <div class="member-code-card">
        <p class="eyebrow">SHOW THIS AT THE COUNTER</p>
        <div class="member-code">${esc(m.memberCode)}</div>
        <p class="muted">Our team will look up your card with this code or your WhatsApp number and add a stamp once your purchase qualifies.</p>
        <div class="member-stats"><div><b>${m.lifetimeStamps}</b><small>Stamps earned</small></div><div><b>${m.rewardsRedeemed}</b><small>Rewards enjoyed</small></div></div>
      </div>
      <div>
        <h3 class="panel-title">Your activity</h3>
        ${
          history.length
            ? `<ul class="history-list">${history.slice(0, 12).map(historyItem).join("")}</ul>`
            : `<p class="muted">No stamps yet — your first one is just a visit away.</p>`
        }
      </div>
    </div>`;
  $("signOut").onclick = signOut;
  $("refreshCard").onclick = async () => {
    await refreshRewards();
    toast("Card updated");
  };
}

async function signOut() {
  try {
    await logout();
  } catch {
    // cookies are cleared regardless
  }
  authTab = "signin";
  renderSignedOut();
  toast("Signed out");
}

// Only one load runs at a time; extra requests while loading trigger a single re-run.
let refreshing = null;
let refreshQueued = false;
function refreshRewards() {
  if (refreshing) {
    refreshQueued = true;
    return refreshing;
  }
  refreshing = loadRewards().finally(() => {
    refreshing = null;
    if (refreshQueued) {
      refreshQueued = false;
      refreshRewards();
    }
  });
  return refreshing;
}

async function loadRewards() {
  const user = await getUser();
  if (!user) return renderSignedOut();
  try {
    const me = await api("/api/rewards/me");
    if (me.config) rewardsConfig = me.config;
    applyConfig();
    if (me.member) return renderMember(me);

    // First sign-in after signup: create the card from the details given at signup.
    const meta = user.userMetadata || {};
    if (!autoProfileTried && meta.full_name && meta.phone) {
      autoProfileTried = true;
      try {
        const created = await api("/api/rewards/me", {
          method: "POST",
          body: { fullName: meta.full_name, phone: meta.phone },
        });
        return renderMember(created);
      } catch (err) {
        return renderProfileForm(me, err.message);
      }
    }
    renderProfileForm(me);
  } catch (err) {
    if (err.status === 401) {
      await logout().catch(() => {});
      authTab = "signin";
      return renderSignedOut("Your session has expired. Please sign in again.");
    }
    panel.innerHTML = `<div class="notice error">${esc(err.message)}</div><button class="button small outline" id="retryRewards">Try again</button>`;
    $("retryRewards").onclick = () => refreshRewards();
  }
}

async function initRewards() {
  renderCard(null);
  api("/api/rewards/config")
    .then((c) => {
      rewardsConfig = c;
      applyConfig();
      renderCard(null);
    })
    .catch(() => {});
  await refreshRewards();
    $("rewards")?.scrollIntoView({ behavior: "smooth" });
  });
  await refreshRewards();
  onAuthChange((event) => {
    if (event === "login" || event === "logout") refreshRewards();
  });
}

if (panel) {
  initRewards();
}
