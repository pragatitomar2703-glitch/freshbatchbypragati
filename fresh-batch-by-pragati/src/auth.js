// Supabase phone OTP authentication + Rewards API helpers.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./supabase-config.js";

const AUTH_BASE = SUPABASE_URL + "/auth/v1";
const EDGE_FUNCTION = SUPABASE_URL + "/functions/v1/rewards-api";
const STORAGE_KEY = "sb-" + new URL(SUPABASE_URL).hostname.split(".")[0] + "-auth-token-phone-v1";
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
  } catch { return null; }
}
function saveSession(value) {
  if (!value?.access_token || !value?.refresh_token) return null;
  const session = { ...value, expires_at: value.expires_at || Math.floor(Date.now() / 1000) + Number(value.expires_in || 3600) };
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
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(AUTH_BASE + "/" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.msg || data.message || data.error_description || data.error || "Authentication failed (" + response.status + ")");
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
export const formatDate = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export function normalizePhoneForAuth(value) {
  let digits = String(value ?? "").trim().replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = "91" + digits;
  if (digits.length < 11 || digits.length > 15) {
    const error = new Error("Enter a valid mobile number with country code, e.g. +91 98765 43210.");
    error.code = "invalid_phone";
    throw error;
  }
  return "+" + digits;
}
export function formatPhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 12 && digits.startsWith("91")) return "+91 " + digits.slice(2, 7) + " " + digits.slice(7);
  if (digits.length === 10) return "+91 " + digits.slice(0, 5) + " " + digits.slice(5);
  return "+" + digits;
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
  return { id: user.id, phone: user.phone || user.user_metadata?.phone || "", userMetadata: user.user_metadata || {}, appMetadata: user.app_metadata || {} };
}

export async function sendPhoneOtp(value, { createUser = false, metadata = {} } = {}) {
  const phone = normalizePhoneForAuth(value);
  await authRequest("otp", { method: "POST", body: { phone, create_user: createUser, data: metadata } });
  return phone;
}
export async function verifyPhoneOtp(value, valueToken) {
  const phone = normalizePhoneForAuth(value);
  const token = String(valueToken ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(token)) {
    const error = new Error("Enter the 6-digit verification code.");
    error.code = "invalid_otp";
    throw error;
  }
  const data = await authRequest("verify", { method: "POST", body: { phone, token, type: "sms" } });
  const session = saveSession(data.session || data);
  if (!session) throw new Error("No login session was returned. Please request a new code.");
  return userView(data.user || session.user);
}

export async function refreshSession() {
  const current = readSession();
  if (!current?.refresh_token) return null;
  try {
    const next = await authRequest("token?grant_type=refresh_token", { method: "POST", body: { refresh_token: current.refresh_token } });
    return saveSession(next);
  } catch (error) {
    if (error.status === 400 || error.status === 401) clearSession();
    throw error;
  }
}
async function currentSession() {
  let session = readSession();
  if (!session) return null;
  if (Number(session.expires_at || 0) <= Math.floor(Date.now() / 1000) + 60) session = await refreshSession().catch(() => null);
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
export async function logout() {
  const session = readSession();
  try {
    if (session?.access_token) await authRequest("logout", { method: "POST", token: session.access_token });
  } finally { clearSession(); }
}
export function onAuthChange(callback) {
  if (typeof callback !== "function") return () => {};
  listeners.add(callback);
  const storageListener = (event) => { if (event.key === STORAGE_KEY) callback(event.newValue ? "login" : "logout", null); };
  window.addEventListener("storage", storageListener);
  return () => { listeners.delete(callback); window.removeEventListener("storage", storageListener); };
}
export function authErrorMessage(error) {
  const message = String(error?.message || "");
  const code = String(error?.code || "");
  if (error?.status === 429) return "Too many OTP requests. Please wait before trying again.";
  if (/invalid_phone|phone.*invalid|invalid.*phone/i.test(code + " " + message)) return "Enter a valid mobile number with country code, e.g. +91 98765 43210.";
  if (/otp.*expired|token.*expired|invalid.*otp|otp.*invalid/i.test(message)) return "That code is invalid or has expired. Request a new OTP and try again.";
  if (/sms|phone provider|provider.*phone|twilio|messagebird|vonage/i.test(message)) return message + " Check that Phone Auth and your SMS provider are configured in Supabase.";
  if (/signup_disabled/i.test(code)) return "New Rewards Club registrations are currently closed. Please contact us.";
  if (error?.status === 401) return "Your session has expired. Please request a new OTP.";
  return message || "Something went wrong. Please try again.";
}
export function renderStampCircles(container, count, required = 6) {
  container.innerHTML = Array.from({ length: required }, (_, i) =>
    '<div class="stamp ' + (i < count ? "filled" : "") + '" aria-label="Stamp ' + (i + 1) + " " + (i < count ? "collected" : "empty") + '">' + (i < count ? "♥" : "♡") + "</div>"
  ).join("");
}
export async function api(path, { method = "GET", body } = {}) {
  const url = EDGE_FUNCTION + "?route=" + encodeURIComponent(path);
  const send = async (session) => {
    const headers = { apikey: SUPABASE_PUBLISHABLE_KEY };
    if (session?.access_token) headers.Authorization = "Bearer " + session.access_token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  };
  let session = await currentSession().catch(() => null);
  let response = await send(session);
  if (response.status === 401 && session) {
    session = await refreshSession().catch(() => null);
    if (session) response = await send(session);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "Request failed (" + response.status + ")");
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  return data;
}
