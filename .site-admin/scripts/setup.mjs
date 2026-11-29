import { chmod, readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseEnv } from "node:util";
import { passwordVerifier } from "../src/auth.mjs";

if (!process.stdin.isTTY) {
  console.error("Run setup in a terminal.");
  process.exit(1);
}

const file = new URL("../.env.local", import.meta.url);
let current = {};
try { current = parseEnv(await readFile(file, "utf8")); }
catch (error) { if (error.code !== "ENOENT") throw error; }

const terminal = createInterface({
  input: process.stdin,
  output: new Writable({ write(_chunk, _encoding, done) { done(); } }),
  terminal: true,
  historySize: 0
});

async function secret(prompt) {
  process.stdout.write(prompt);
  const value = await terminal.question("");
  process.stdout.write("\n");
  if (/[\x00-\x1f\x7f"']/.test(value)) {
    throw new Error("请换一个不含引号和控制字符的值。");
  }
  return value;
}

try {
  const password = await secret("Harry 的新后台口令（至少 12 个字符，输入不显示） ");
  if (password.length < 12) throw new Error("后台口令至少需要 12 个字符。");
  const confirmation = await secret("再输入一次口令 ");
  if (password !== confirmation) throw new Error("两次输入的口令不同。");
  const github = await secret("GitHub 发布令牌（可回车保留或跳过） ");
  const notion = await secret("Notion 只读集成令牌（可回车保留或跳过） ");
  const values = {
    ADMIN_PASSWORD_HASH: await passwordVerifier(password),
    SITE_PUBLISH_TOKEN: github || current.SITE_PUBLISH_TOKEN || "",
    NOTION_TOKEN: notion || current.NOTION_TOKEN || ""
  };
  const content = Object.entries(values).map(([key, value]) => `${key}="${value}"\n`).join("");
  await writeFile(file, content, { mode: 0o600 });
  await chmod(file, 0o600);
  console.log("已保存本地后台设置。用 npm start 启动或重启后台。");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  terminal.close();
}
