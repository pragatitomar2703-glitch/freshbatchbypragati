// Shared Netlify Identity + API helpers for the customer and staff pages.
import {
  AuthError,
  MissingIdentityError,
  acceptInvite,
  getUser,
  handleAuthCallback,
  login,
  logout,
  onAuthChange,
  refreshSession,
  requestPasswordRecovery,
  signup,
  updateUser,
} from "@netlify/identity";

export { getUser, login, logout, onAuthChange, requestPasswordRecovery, signup };

export const $ = (id) => document.getElementById(id);

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

export const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

export const formatDate = (iso) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function formatPhone(digits) {
  const d = String(digits || "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return d ? `+${d}` : "";
}

export function toast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}

// Calls the Rewards API. The Identity session cookie is sent automatically.
export async function api(path, { method = "GET", body } = {}) {
  const run = () =>
    fetch(path, {
      method,
      credentials: "same-origin",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  let res = await run();
  if (res.status === 401) {
    const refreshed = await refreshSession().catch(() => null);
    if (refreshed) res = await run();
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    // empty body
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export function authErrorMessage(error) {
  if (error instanceof MissingIdentityError) {
    return "Sign-in is not available right now. Please try again shortly.";
  }
  if (error instanceof AuthError) {
    const msg = String(error.message || "");
    if (/not confirmed/i.test(msg)) return "Please confirm your email first — check your inbox for the confirmation link.";
    if (/invalid_grant|invalid (email|login)|password/i.test(msg) && (!error.status || error.status === 400 || error.status === 401)) {
      return "Invalid email or password.";
    }
    switch (error.status) {
      case 400:
      case 401:
        return "Invalid email or password.";
      case 403:
        return "New sign-ups are currently closed. Please contact us.";
      case 422:
        return /password/i.test(msg) ? "Please choose a stronger password (at least 8 characters)." : msg || "Please check your details.";
      case 429:
        return "Too many attempts. Please check your inbox or try again in a few minutes.";
      default:
        return msg || "Something went wrong. Please try again.";
    }
  }
  return error?.message || "Something went wrong. Please try again.";
}

// ---------- Email-link callbacks (confirmation, invite, password recovery) ----------

function ensureDialog() {
  let dialog = $("authDialog");
  if (dialog) return dialog;
  dialog = document.createElement("dialog");
  dialog.id = "authDialog";
  dialog.className = "auth-dialog";
  document.body.appendChild(dialog);
  return dialog;
}

function passwordDialog({ title, intro, submitLabel, onSubmit }) {
  const dialog = ensureDialog();
  dialog.innerHTML = `
    <form class="auth-form" id="authDialogForm">
      <p class="eyebrow">THE FRESH BATCH REWARDS CLUB</p>
      <h2>${esc(title)}</h2>
      <p class="muted">${esc(intro)}</p>
      <label class="field"><span>New password</span>
        <input type="password" name="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label>
      <label class="field"><span>Confirm password</span>
        <input type="password" name="confirm" required minlength="8" autocomplete="new-password"></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="button primary full" type="submit">${esc(submitLabel)}</button>
    </form>`;
  const form = dialog.querySelector("form");
  const errorEl = form.querySelector(".form-error");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { password, confirm } = Object.fromEntries(new FormData(form));
    errorEl.hidden = true;
    if (password !== confirm) {
      errorEl.textContent = "Passwords do not match.";
      errorEl.hidden = false;
      return;
    }
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await onSubmit(password);
      dialog.close();
    } catch (err) {
      errorEl.textContent = authErrorMessage(err);
      errorEl.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
  dialog.showModal();
}

// Must run on page load: processes #confirmation_token, #invite_token, #recovery_token, etc.
export async function processAuthCallback(onSignedIn) {
  try {
    const result = await handleAuthCallback();
    if (!result) return;
    history.replaceState(null, "", location.pathname + location.search);
    switch (result.type) {
      case "confirmation":
        toast("Email confirmed — welcome to the Rewards Club!");
        await onSignedIn?.();
        break;
      case "oauth":
      case "email_change":
        await onSignedIn?.();
        break;
      case "recovery":
        passwordDialog({
          title: "Set a new password",
          intro: "Choose a new password for your account.",
          submitLabel: "Save new password",
          onSubmit: async (password) => {
            await updateUser({ password });
            toast("Password updated");
            await onSignedIn?.();
          },
        });
        break;
      case "invite":
        passwordDialog({
          title: "Accept your invitation",
          intro: "Create a password to activate your account.",
          submitLabel: "Activate account",
          onSubmit: async (password) => {
            await acceptInvite(result.token, password);
            toast("Account activated");
            await onSignedIn?.();
          },
        });
        break;
    }
  } catch (err) {
    toast(authErrorMessage(err));
  }
}

export function renderStampCircles(container, count, required = 6) {
  container.innerHTML = Array.from(
    { length: required },
    (_, i) => `<div class="stamp ${i < count ? "filled" : ""}" aria-label="Stamp ${i + 1} ${i < count ? "collected" : "empty"}">${i < count ? "♥" : "♡"}</div>`
  ).join("");
}
