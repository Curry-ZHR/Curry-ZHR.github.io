import { AdminError, normalizeSite } from "./schema.mjs";

const DATA = "_data/homepage";
const MANAGED = `${DATA}/managed.json`;
const MAX_SITE_BYTES = 850_000;

function encodeBase64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return btoa(binary);
}

export function githubRepository(env, fetcher = fetch) {
  const origin = "https://api.github.com";
  const base = "/repos/" + env.GITHUB_REPOSITORY;
  const branch = encodeURIComponent(env.GITHUB_BRANCH);
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;

  async function request(path, { method = "GET", body, optional = false, refUpdate = false, account = false } = {}) {
    let response;
    try {
      response = await fetcher(origin + (account ? "" : base) + path, {
        method, headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000)
      });
    } catch {
      throw new AdminError(502, "暂时无法连接 GitHub，请重试。");
    }
    if (optional && response.status === 404) return null;
    if (refUpdate && (response.status === 409 || response.status === 422)) {
      throw new AdminError(409, "网站分支已有更新。请重新载入最新内容，再发布你的修改。");
    }
    if (account && response.status === 401) {
      throw new AdminError(401, "GitHub 令牌无效或已过期。");
    }
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      throw new AdminError(502, "GitHub 拒绝了请求。请检查发布凭据权限或稍后重试。");
    }
    if (!response.ok) throw new AdminError(502, `GitHub 请求失败（${response.status}）。`);
    return response.json();
  }

  async function file(path, revision, optional = false) {
    const entry = await request(`/contents/${path}?ref=${encodeURIComponent(revision)}`, { optional });
    if (!entry) return null;
    if (entry.encoding !== "base64" || typeof entry.content !== "string") {
      throw new AdminError(502, "GitHub 返回的网站文件无法读取。");
    }
    const content = Uint8Array.fromBase64?.(entry.content) ??
      Uint8Array.from(atob(entry.content), (character) => character.charCodeAt(0));
    return new TextDecoder().decode(content);
  }

  async function head() {
    return (await request(`/git/ref/heads/${branch}`)).object.sha;
  }

  async function authorize(owner) {
    const [user, metadata] = await Promise.all([request("/user", { account: true }), request("")]);
    if (user.login?.toLowerCase() !== owner.toLowerCase() || metadata.permissions?.push !== true) {
      throw new AdminError(403, "请使用站点所有者的 GitHub 仓库写入令牌。");
    }
    return user.login;
  }

  async function read(legacy) {
    const revision = await head();
    const original = await file(MANAGED, revision, true);
    if (original === null && !legacy) {
      throw new AdminError(409, "管理数据尚未初始化，请先在本机后台发布一次。");
    }
    const content = normalizeSite(original === null ? await legacy(revision) : JSON.parse(original));
    return { revision, content, original };
  }

  async function publish({ content, revision, attachments = [], message }) {
    if (!env.GITHUB_TOKEN) throw new AdminError(503, "发布服务正在等待配置 GitHub 写入凭据。");
    const data = `${JSON.stringify(content, null, 2)}\n`;
    if (new TextEncoder().encode(data).length > MAX_SITE_BYTES) {
      throw new AdminError(413, "公开内容数据过大。请缩短笔记或改用原文链接。");
    }
    if ((await head()) !== revision) {
      throw new AdminError(409, "网站分支已有更新。请重新载入最新内容，再发布你的修改。");
    }
    const [parent, ...blobs] = await Promise.all([
      request(`/git/commits/${revision}`),
      ...attachments.map(({ path, bytes }) => request("/git/blobs", {
        method: "POST", body: { encoding: "base64", content: encodeBase64(bytes) }
      }).then(({ sha }) => ({ path, mode: "100644", type: "blob", sha })))
    ]);
    const tree = await request("/git/trees", {
      method: "POST",
      body: {
        base_tree: parent.tree.sha,
        tree: [{ path: MANAGED, mode: "100644", type: "blob", content: data }, ...blobs]
      }
    });
    if (tree.sha === parent.tree.sha) return { revision, published: false };
    const commit = await request("/git/commits", {
      method: "POST", body: { message, tree: tree.sha, parents: [revision] }
    });
    await request(`/git/refs/heads/${branch}`, { method: "PATCH", body: { sha: commit.sha, force: false }, refUpdate: true });
    return { revision: commit.sha, published: true };
  }

  return { authorize, file, read, publish };
}
