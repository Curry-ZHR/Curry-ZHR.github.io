import { timingSafeEqual } from "node:crypto";
import { AdminError } from "./schema.mjs";

const TTL = 8 * 60 * 60;
const encoder = new TextEncoder();
const urlEncode = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const now = () => Math.floor(Date.now() / 1000);

export function origin(request, env) {
  return env.ADMIN_ORIGIN || new URL(request.url).origin;
}

function cookieParams(request, env) {
  const secure = new URL(origin(request, env)).protocol === "https:";
  return { name: secure ? "__Host-harry_admin" : "harry_admin_local", secure };
}

export function assertSameOrigin(request, env) {
  if (request.headers.get("Origin") !== origin(request, env) ||
      request.headers.get("X-Site-Admin") !== "1") {
    throw new AdminError(403, "请在网站后台完成该操作。");
  }
}

function cookie(request, env, value, maxAge) {
  const { name, secure } = cookieParams(request, env);
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

async function signature(env, payload) {
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return urlEncode(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload))));
}

async function matches(a, b) {
  const [first, second] = await Promise.all([a, b].map(async (value) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))));
  return timingSafeEqual(first, second);
}

function configured(env) {
  return Boolean(env.ADMIN_USERNAME && env.ADMIN_PASSWORD?.length >= 12 && env.SESSION_SECRET?.length >= 32);
}

export async function session(request, env) {
  if (!configured(env)) return false;
  const { name } = cookieParams(request, env);
  const matching = request.headers.get("Cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1);
  if (!matching || !/^\d{10}\.[\w-]{22}\.[\w-]{43}$/.test(matching)) return false;
  const [expiry, nonce, mac] = matching.split(".");
  if (Number(expiry) <= now()) return false;
  return matches(mac, await signature(env, `${expiry}.${nonce}`));
}

export async function login(request, env) {
  if (!configured(env)) {
    throw new AdminError(503, "后台还没有设置管理员口令。请先运行后台配置命令。");
  }
  const [{ success: networkAllowed }, { success: accountAllowed }] = await Promise.all([
    env.LOGIN_LIMIT.limit({ key: request.headers.get("X-Admin-Client") || "local" }),
    env.ACCOUNT_LIMIT.limit({ key: env.ADMIN_USERNAME })
  ]);
  if (!networkAllowed || !accountAllowed) throw new AdminError(429, "尝试次数过多，请一分钟后重试。");
  const data = await request.json();
  if (typeof data?.username !== "string" || typeof data?.password !== "string" ||
      data.username.length > 100 || data.password.length > 4096) {
    throw new AdminError(401, "用户名或口令有误。");
  }
  const [userMatches, passwordMatches] = await Promise.all([
    matches(data.username, env.ADMIN_USERNAME),
    matches(data.password, env.ADMIN_PASSWORD)
  ]);
  if (!(userMatches && passwordMatches)) throw new AdminError(401, "用户名或口令有误。");

  const payload = `${now() + TTL}.${urlEncode(crypto.getRandomValues(new Uint8Array(16)))}`;
  return cookie(request, env, `${payload}.${await signature(env, payload)}`, TTL);
}

export function logout(request, env) {
  return cookie(request, env, "", 0);
}
