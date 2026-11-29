import { preparePublication } from "./publish.mjs";
import { githubRepository } from "./repository.mjs";
import { AdminError } from "./schema.mjs";

const OWNER = "Curry-ZHR";
const GITHUB_REPOSITORY = "Curry-ZHR/Curry-ZHR.github.io";
const GITHUB_BRANCH = "master";
const SITE_URL = "https://curry-zhr.github.io";

export function githubAdmin() {
  let repo;
  let username;

  return async function api(path, { json, form } = {}) {
    if (path === "session") {
      return {
        authenticated: Boolean(repo), username, siteUrl: SITE_URL,
        publishEnabled: Boolean(repo), notionEnabled: false
      };
    }
    if (path === "login") {
      const token = json?.githubToken?.trim();
      if (!token) throw new AdminError(401, "请输入 GitHub 发布令牌。");
      const candidate = githubRepository({ GITHUB_TOKEN: token, GITHUB_REPOSITORY, GITHUB_BRANCH });
      username = await candidate.authorize(OWNER);
      repo = candidate;
      return { authenticated: true };
    }
    if (path === "logout") {
      repo = undefined;
      username = undefined;
      return { authenticated: false };
    }
    if (!repo) throw new AdminError(401, "请先登录后台。");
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
