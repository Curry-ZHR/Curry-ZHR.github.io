import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import app from "../src/index.mjs";
import { siteConfig } from "../src/config.mjs";
import { createAdminServer } from "../src/server.mjs";

let local = {};
try {
  local = parseEnv(readFileSync(new URL("../.env.local", import.meta.url), "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const values = { ...local, ...process.env };
const port = Number(values.SITE_ADMIN_PORT || 8787);
const codespace = values.CODESPACES === "true";
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid admin port");
const host = codespace ? "0.0.0.0" : "127.0.0.1";
const origin = codespace
  ? `https://${values.CODESPACE_NAME}-${port}.${values.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
  : `http://127.0.0.1:${port}`;
if (codespace && (!values.CODESPACE_NAME || !values.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN)) {
  throw new Error("The GitHub Codespaces port origin is unavailable");
}
const env = { ...siteConfig(values), ADMIN_ORIGIN: origin };
const server = createAdminServer(app, env);
server.listen(port, host, () => {
  console.log(`Harry site admin: ${origin}`);
  if (!env.ADMIN_PASSWORD && !env.ADMIN_PASSWORD_HASH) {
    console.log("Set the ADMIN_PASSWORD Codespaces secret or run npm run setup.");
  }
});
