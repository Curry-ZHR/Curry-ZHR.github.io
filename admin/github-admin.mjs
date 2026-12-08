import { preparePublication } from "./publish.mjs";
import { githubRepository } from "./repository.mjs";
import { AdminError } from "./schema.mjs";
import { bindAccount, unlockAccount } from "./credential-vault.mjs";

const OWNER = "Curry-ZHR";
const GITHUB_REPOSITORY = "Curry-ZHR/Curry-ZHR.github.io";
const GITHUB_BRANCH = "master";
const SITE_URL = "https://curry-zhr.github.io";

export function githubAdmin() {
  let repo;
  let username;
  let token;

  return async function api(path, { json, form } = {}) {
    if (path === "session") {
      return {
        authenticated: Boolean(repo), username, siteUrl: SITE_URL,
        publishEnabled: Boolean(repo), notionEnabled: false
      };
    }
    if (path === "login") {
      const hasToken = typeof json?.githubToken === "string";
      const credential = hasToken ? json.githubToken.trim() : await unlockAccount(json?.username, json?.password);
      if (!credential) throw new AdminError(401, "请输入 GitHub 发布令牌。");
      const candidate = githubRepository({ GITHUB_TOKEN: credential, GITHUB_REPOSITORY, GITHUB_BRANCH });
      try {
        username = await candidate.authorize(OWNER);
      } catch (error) {
        if (!hasToken && error.status === 401) {
          throw new AdminError(401, "这个账号绑定的令牌已失效。请用新令牌登录后重新绑定。");
        }
        throw error;
      }
      token = credential;
      repo = candidate;
      return { authenticated: true };
    }
    if (path === "logout") {
      repo = undefined;
      username = undefined;
      token = undefined;
      return { authenticated: false };
    }
    if (!repo) throw new AdminError(401, "请先登录后台。");
    if (path === "bind-account") {
      await bindAccount({ username: json?.username, password: json?.password, token, replace: json?.replace === true });
      return { bound: true };
    }
    if (path === "content") {
      const { revision, content } = await repo.read();
      return { revision, content };
    }
    if (path === "publish") {
      const data = await preparePublication(form);
      const result = await repo.publish({ ...data, message: "Publish personal site content" });
      return { ...result, content: data.content };
    }
    throw new AdminError(404, "找不到该操作。");
  };
}
