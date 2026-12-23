export type Role = "admin" | "student" | "hall";

const KEY = (r: Role) => `haos.token.${r}`;

export function getToken(role: Role): string | null {
  try { return localStorage.getItem(KEY(role)); } catch { return memory[role] ?? null; }
}
const memory: Partial<Record<Role, string>> = {};
export function setToken(role: Role, token: string | null) {
  memory[role] = token ?? undefined;
  try { token ? localStorage.setItem(KEY(role), token) : localStorage.removeItem(KEY(role)); } catch { /* storage unavailable */ }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const DEMO = import.meta.env.VITE_DEMO === "1";

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; role?: Role } = {}): Promise<T> {
  if (DEMO) {
    const { handle, HttpError } = await import("./demo/server");
    try {
      const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
      return JSON.parse(JSON.stringify(await handle(method, path, opts.body ?? {}, opts.role ? getToken(opts.role) : null))) as T;
    } catch (e: any) {
      if (e instanceof HttpError) throw new ApiError(e.status, e.message);
      throw e;
    }
  }
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.role) {
    const t = getToken(opts.role);
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  const res = await fetch(path, { method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"), headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const detail = data?.detail;
    const msg = typeof detail === "string" ? detail : Array.isArray(detail) ? detail.map((d: any) => d.msg).join("; ") : `Request failed (${res.status})`;
    if (res.status === 401 && opts.role) setToken(opts.role, null);
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export async function login(role: Role, username: string, password: string, hall_id?: string) {
  const r = await api<{ token: string }>("/api/auth/login", { body: { role, username, password, hall_id } });
  setToken(role, r.token);
  return r;
}

export async function signIn(role: Role, subject?: string) {
  const r = await api<{ token: string }>("/api/auth/demo", { body: { role, subject } });
  setToken(role, r.token);
  return r;
}

// ---------- formatting
export const pct = (x: number | null | undefined, digits = 0) => (x == null ? "n/a" :`${(x * 100).toFixed(digits)}%`);
export const int = (x: number | null | undefined) => (x == null ? "0" : x.toLocaleString("en-NG"));
export const naira = (x: number | null | undefined) => (x == null ? "" : `₦${x.toLocaleString("en-NG")}`);
export function when(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso + (iso.endsWith("Z") ? "" : "Z"));
  return d.toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
}
export function day(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso + (iso.endsWith("Z") ? "" : "Z"));
  return d.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export const OFFER_STATUS: Record<string, { label: string; tone: string }> = {
  offered: { label: "Offered", tone: "info" },
  accepted: { label: "Accepted", tone: "warn" },
  checked_in: { label: "Checked in", tone: "good" },
  lapsed: { label: "Lapsed", tone: "plain" },
  declined: { label: "Declined", tone: "plain" },
  released: { label: "Released", tone: "plain" },
  revoked: { label: "Revoked", tone: "bad" },
};

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
