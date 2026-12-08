import { AdminError } from "./schema.mjs";

const PREFIX = "harry-site-admin:account:";
const encoder = new TextEncoder();

function accountKey(username) {
  const name = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (!name || name.length > 64) throw new AdminError(400, "请输入 1 到 64 个字符的用户名。");
  return PREFIX + name;
}

async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600_000 },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}

function readAccount(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    throw new AdminError(503, "此浏览器无法访问本地账号。请试用 GitHub 令牌登录。");
  }
}

export async function bindAccount({ username, password, token, replace = false }) {
  const key = accountKey(username);
  if (typeof password !== "string" || password.length < 12 || password.length > 512) {
    throw new AdminError(400, "密码需为 12 到 512 个字符。");
  }
  if (!replace && readAccount(key)) {
    throw new AdminError(409, "这个用户名在此浏览器已有绑定。");
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(key) },
    await deriveKey(password, salt), encoder.encode(token)
  );
  if (!replace && readAccount(key)) {
    throw new AdminError(409, "这个用户名在此浏览器已有绑定。");
  }
  try {
    localStorage.setItem(key, JSON.stringify({
      version: 1, salt: Array.from(salt), iv: Array.from(iv), encrypted: Array.from(new Uint8Array(encrypted))
    }));
  } catch {
    throw new AdminError(503, "无法将账号保存到此浏览器。仍可使用 GitHub 令牌登录。");
  }
}

export async function unlockAccount(username, password) {
  const key = accountKey(username);
  const payload = readAccount(key);
  if (!payload) {
    throw new AdminError(401, "此浏览器还没有绑定这个用户名。请用 GitHub 令牌登录后设置密码登录。");
  }
  if (typeof password !== "string" || password.length < 12 || password.length > 512) {
    throw new AdminError(401, "密码有误，请重试。");
  }
  try {
    const { version, salt, iv, encrypted } = JSON.parse(payload);
    if (version !== 1 || salt?.length !== 16 || iv?.length !== 12 || encrypted?.length > 4096) {
      throw new Error("Invalid encrypted account");
    }
    const decoded = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: Uint8Array.from(iv), additionalData: encoder.encode(key) },
      await deriveKey(password, Uint8Array.from(salt)), Uint8Array.from(encrypted)
    );
    return new TextDecoder().decode(decoded);
  } catch {
    throw new AdminError(401, "密码有误或本地绑定已损坏。可用 GitHub 令牌重新绑定。");
  }
}
