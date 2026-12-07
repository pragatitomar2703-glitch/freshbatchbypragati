// Supabase Auth + Rewards API helpers shared by the customer and staff pages.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./supabase-config.js";

const AUTH_BASE = `${SUPABASE_URL}/auth/v1`;
const EDGE_FUNCTION = `${SUPABASE_URL}/functions/v1/rewards-api`;
const STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
const listeners = new Set();

function emitAuth(event, session = null) {
  for (const listener of listeners) {
    try { listener(event, session); } catch (error) { console.error("Auth listener failed", error); }
  }
  window.dispatchEvent(new CustomEvent("freshbatch:auth", { detail: { event, session } }));
}

function readSession() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return value?.access_token && value?.refresh_token ? value : null;
  } catch {
    return null;
  }
}

function saveSession(value) {
  if (!value?.access_token || !value?.refresh_token) return null;
  const session = {
    ...value,
    expires_at: value.expires_at || Math.floor(Date.now() / 1000) + Number(value.expires_in || 3600),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  emitAuth("login", session);
  return session;
}

function clearSession() {
  localStorage.removeItem(STORAGE_KEY);
  emitAuth("logout", null);
}

async function authRequest(path, { method = "GET", body, token } = {}) {
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${AUTH_BASE}/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.msg || data.message || data.error_description || data.error || `Authentication failed (${response.status})`);
    error.status = response.status;
    error.code = data.code || data.error_code;
    throw error;
  }
  return data;
}

export const $ = (id) => document.getElementById(id);

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

export const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

export const formatDate = (iso) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function formatPhone(value) {
  let digits = String(value || "").replace(/^\+/, "");
  if (digits.length === 12 && digits.startsWith("91")) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  return digits ? `+${digits}` : "";
}

export function toast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
}

function userView(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email || "",
    phone: user.phone || "",
    userMetadata: user.user_metadata || {},
    appMetadata: user.app_metadata || {},
    confirmedAt: user.email_confirmed_at || user.confirmed_at || null,
  };
}

export async function refreshSession() {
  const current = readSession();
  if (!current?.refresh_token) return null;
  try {
    const next = await authRequest("token?grant_type=refresh_token", {
      method: "POST",
      body: { refresh_token: current.refresh_token },
    });
    return saveSession(next);
  } catch (error) {
    if (error.status === 400 || error.status === 401) clearSession();
    throw error;
  }
}

async function currentSession() {
  let session = readSession();
  if (!session) return null;
  if (Number(session.expires_at || 0) <= Math.floor(Date.now() / 1000) + 60) {
    session = await refreshSession().catch(() => null);
  }
  return session;
}

export async function getUser() {
  const session = await currentSession();
  if (!session) return null;
  try {
    const user = await authRequest("user", { token: session.access_token });
    return userView(user);
  } catch (error) {
    if (error.status === 401) {
      const renewed = await refreshSession().catch(() => null);
      if (renewed) {
        try { return userView(await authRequest("user", { token: renewed.access_token })); }
        catch { clearSession(); return null; }
      }
      clearSession();
      return null;
    }
    throw error;
  }
}

export function normalizePhoneNumber(value) {
  const raw = String(value ?? "").trim();
  let digits = raw.replace(/\D/g, "");
  if (!raw.startsWith("+") && digits.startsWith("0") && digits.length === 11) digits = digits.slice(1);
  if (!raw.startsWith("+") && digits.length === 10) digits = "91" + digits;
  if (digits.length < 11 || digits.length > 15) {
    const error = new Error("Enter a valid mobile number with country code, for example +91 98765 43210.");
    error.code = "invalid_phone";
    throw error;
  }
  return "+" + digits;
}

export async function requestPhoneOtp(phone, { fullName = "", createUser = true } = {}) {
  const normalized = normalizePhoneNumber(phone);
  const body = { phone: normalized, create_user: Boolean(createUser), channel: "sms" };
  if (String(fullName).trim()) body.data = { full_name: String(fullName).trim().slice(0, 80) };
  await authRequest("otp", { method: "POST", body });
  return normalized;
}

export async function verifyPhoneOtp(phone, token) {
  const normalized = normalizePhoneNumber(phone);
  const code = String(token ?? "").replace(/\D/g, "");
  if (!/^\d{6}$/.test(code)) {
    const error = new Error("Enter the 6-digit code sent to your mobile number.");
    error.code = "invalid_otp";
    throw error;
  }
  const data = await authRequest("verify", {
    method: "POST",
    body: { phone: normalized, token: code, type: "sms" },
  });
  if (!data.session) throw new Error("The code was accepted but no login session was returned. Please request a new code.");
  saveSession(data.session);
  return userView(data.user);
}

export async function signup(email, password, metadata = {}) {
  const redirect = new URL("/rewards", window.location.origin).toString();
  const data = await authRequest(`signup?redirect_to=${encodeURIComponent(redirect)}`, {
    method: "POST",
    body: { email, password, data: metadata },
  });
  if (data.session) saveSession(data.session);
  return userView(data.user) || {};
}

export async function login(email, password) {
  const data = await authRequest("token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  saveSession(data);
  return userView(data.user);
}

export async function logout() {
  const session = readSession();
  try {
    if (session?.access_token) {
      await authRequest("logout", { method: "POST", token: session.access_token });
    }
  } finally {
    clearSession();
  }
}

export function onAuthChange(callback) {
  if (typeof callback !== "function") return () => {};
  listeners.add(callback);
  const storageListener = (event) => {
    if (event.key === STORAGE_KEY) callback(event.newValue ? "login" : "logout", null);
  };
  window.addEventListener("storage", storageListener);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", storageListener);
  };
}

export async function requestPasswordRecovery(email) {
  const redirect = new URL("/rewards", window.location.origin).toString();
  return authRequest(`recover?redirect_to=${encodeURIComponent(redirect)}`, {
    method: "POST",
    body: { email },
  });
}

export async function updateUser(updates) {
  const session = await currentSession();
  if (!session) {
    const error = new Error("Your session has expired. Please sign in again.");
    error.status = 401;
    throw error;
  }
  const data = await authRequest("user", {
    method: "PUT",
    token: session.access_token,
    body: updates,
  });
  return userView(data);
}

export function authErrorMessage(error) {
  const message = String(error?.message || "");
  const code = String(error?.code || "");
  if (/otp_expired|invalid_otp|token.*(invalid|expired)|invalid.*otp/i.test(`${code} ${message}`)) return "That code is invalid or expired. Request a new SMS code and try again.";
  if (/sms.*(provider|send)|phone.*(disabled|not enabled)/i.test(`${code} ${message}`)) return "SMS verification is not configured yet. Please contact Fresh Batch support.";
  if (code === "invalid_phone") return message;
  if (/email_not_confirmed|not confirmed/i.test(`${code} ${message}`)) {
    return "Please confirm your email first — check your inbox for the confirmation link.";
  }
  if (/invalid login credentials|invalid_grant|invalid email or password/i.test(message) || error?.status === 401) {
    return "Invalid email or password.";
  }
  if (/weak_password|password should be/i.test(`${code} ${message}`)) {
    return "Please choose a stronger password (at least 8 characters).";
  }
  if (/signup_disabled/i.test(code) || error?.status === 403) {
    return "New sign-ups are currently closed. Please contact us.";
  }
  if (error?.status === 429) return "Too many attempts. Please try again in a few minutes.";
  return message || "Something went wrong. Please try again.";
}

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
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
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
    } catch (error) {
      errorEl.textContent = authErrorMessage(error);
      errorEl.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
  dialog.showModal();
}

export async function processAuthCallback(onSignedIn) {
  try {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    const type = hash.get("type") || query.get("type") || "";
    const accessToken = hash.get("access_token") || query.get("access_token");
    const refreshToken = hash.get("refresh_token") || query.get("refresh_token");
    const tokenHash = hash.get("token_hash") || query.get("token_hash");

    if (hash.get("error_description") || query.get("error_description")) {
      throw new Error(decodeURIComponent(hash.get("error_description") || query.get("error_description")));
    }
    if (tokenHash) {
      const verified = await authRequest("verify", {
        method: "POST",
        body: { token_hash: tokenHash, type: type || "signup" },
      });
      if (verified.session) saveSession(verified.session);
    } else if (accessToken && refreshToken) {
      saveSession({
        access_token: accessToken,
        refresh_token: refreshToken,
        token_type: hash.get("token_type") || "bearer",
        expires_in: Number(hash.get("expires_in") || 3600),
      });
    } else if (query.get("code")) {
      throw new Error("This email link needs a PKCE session. Please request a new confirmation or recovery email.");
    } else {
      return null;
    }

    history.replaceState(null, "", location.pathname);
    if (type === "recovery") {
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
      return { type: "recovery" };
    }
    if (type === "invite") {
      passwordDialog({
        title: "Activate your staff account",
        intro: "Choose a password for your Fresh Batch account.",
        submitLabel: "Activate account",
        onSubmit: async (password) => {
          await updateUser({ password });
          toast("Account activated");
          await onSignedIn?.();
        },
      });
      return { type: "invite" };
    }
    toast("Email confirmed — welcome to the Rewards Club!");
    await onSignedIn?.();
    return { type: "confirmation" };
  } catch (error) {
    toast(authErrorMessage(error));
    return null;
  }
}

export function renderStampCircles(container, count, required = 6) {
  container.innerHTML = Array.from(
    { length: required },
    (_, i) => `<div class="stamp ${i < count ? "filled" : ""}" aria-label="Stamp ${i + 1} ${i < count ? "collected" : "empty"}">${i < count ? "♥" : "♡"}</div>`
  ).join("");
}

export async function api(path, { method = "GET", body } = {}) {
  const url = `${EDGE_FUNCTION}?route=${encodeURIComponent(path)}`;
  const send = async (session) => {
    const headers = { apikey: SUPABASE_PUBLISHABLE_KEY };
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };

  let session = await currentSession().catch(() => null);
  let response = await send(session);
  if (response.status === 401 && session) {
    session = await refreshSession().catch(() => null);
    if (session) response = await send(session);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  return data;
}
