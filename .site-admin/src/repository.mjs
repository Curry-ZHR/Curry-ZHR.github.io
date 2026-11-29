import { Buffer } from "node:buffer";
import { load as yaml, JSON_SCHEMA } from "js-yaml";
import { AdminError, normalizeSite } from "./schema.mjs";

const DATA = "_data/homepage";
const MANAGED = `${DATA}/managed.json`;
const MAX_SITE_BYTES = 850_000;

function dateText(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? "");
}

function emphasis(value) {
  return String(value ?? "").replace(/<span class=['"]hl-red['"]>([^<]+)<\/span>/g, "**$1**");
}

function experienceFromLegacy(item) {
  if (typeof item !== "string") return item;
  const row = item.match(/^(.*?) at <span class=['"]hl-red['"]>([^<]+)<\/span>\.\s*\(([^)]+)\)$/);
  return row ? { role: row[1], organization: row[2], period: row[3] } : { text: emphasis(item) };
}

export function repository(env, fetcher = fetch) {
  const base = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}`;
  const branch = encodeURIComponent(env.GITHUB_BRANCH);
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "harry-site-admin"
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;

  async function request(path, { method = "GET", body, optional = false, refUpdate = false } = {}) {
    let response;
    try {
      response = await fetcher(base + path, {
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
    return Buffer.from(entry.content, "base64").toString("utf8");
  }

  async function legacy(revision) {
    const names = ["about", "internships", "educations", "awards", "publications", "news", "projects"];
    const [config, ...content] = await Promise.all([
      file("_config.yml", revision),
      ...names.map((name) => file(`${DATA}/${name}.yml`, revision, name === "projects"))
    ]);
    const configData = yaml(config, { schema: JSON_SCHEMA });
    const [about, experience, education, awards, publications, news, projects] = content.map((source) =>
      source === null ? [] : yaml(source, { schema: JSON_SCHEMA }) ?? []);
    return {
      version: 1,
      profile: {
        name: configData.name, chineseName: "张华锐", headline: "Robotics & Embodied AI",
        bio: about.join("\n\n"), resume: "/files/harry-zhang-resume.pdf"
      },
      contact: {
        email: configData.author.email,
        github: configData.author.github ? `https://github.com/${configData.author.github}` : "",
        scholar: configData.author.googlescholar
      },
      experience: experience.map(experienceFromLegacy).reverse(),
      education: education.map((item) => typeof item === "string" ? { text: item } : item).reverse(),
      awards: awards.map((item) => ({ text: item })),
      publications,
      updates: news.map((item) => ({
        title: item.title || item.text, summary: item.title ? item.text : "", date: dateText(item.date),
        links: item.links, image: item.image, imageAlt: item.imageAlt
      })),
      projects,
      life: [],
      notes: []
    };
  }

  async function head() {
    return (await request(`/git/ref/heads/${branch}`)).object.sha;
  }

  async function read() {
    const revision = await head();
    const original = await file(MANAGED, revision, true);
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
        method: "POST", body: { encoding: "base64", content: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64") }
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

  return { read, publish };
}
