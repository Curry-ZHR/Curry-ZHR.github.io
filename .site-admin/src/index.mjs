import { assertSameOrigin, login, logout, session } from "./auth.mjs";
import { notionClient } from "./notion.mjs";
import { publication } from "../../admin/publish.mjs";
import { repository } from "./repository.mjs";
import { AdminError } from "../../admin/schema.mjs";

const headers = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: blob:; connect-src 'self'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow"
};

function json(data, { status = 200, cookie } = {}) {
  const response = Response.json(data, { status, headers });
  if (cookie) response.headers.set("Set-Cookie", cookie);
  if (status === 429) response.headers.set("Retry-After", "60");
  return response;
}

async function api(request, env, fetcher, path) {
  if (!["GET", "POST"].includes(request.method)) throw new AdminError(405, "该操作不可用。");
  if (request.method === "POST") assertSameOrigin(request, env);

  if (path === "/api/session" && request.method === "GET") {
    const authenticated = await session(request, env);
    return json({ authenticated, ...(authenticated ? {
      username: env.ADMIN_USERNAME,
      siteUrl: env.SITE_URL,
      publishEnabled: Boolean(env.GITHUB_TOKEN),
      notionEnabled: Boolean(env.NOTION_TOKEN)
    } : {}) });
  }
  if (path === "/api/login" && request.method === "POST") {
    if (Number(request.headers.get("Content-Length") || 0) > 8192) {
      throw new AdminError(413, "登录请求过大。");
    }
    return json({ authenticated: true }, { cookie: await login(request, env) });
  }
  if (path === "/api/logout" && request.method === "POST") {
    return json({ authenticated: false }, { cookie: logout(request, env) });
  }
  if (!(await session(request, env))) throw new AdminError(401, "请先登录后台。");
  if (path === "/api/content" && request.method === "GET") {
    const { revision, content } = await repository(env, fetcher).read();
    return json({ revision, content });
  }
  if (path === "/api/publish" && request.method === "POST") {
    if (!env.GITHUB_TOKEN) throw new AdminError(503, "后台还没有设置 GitHub 发布凭据。");
    const data = await publication(request);
    const result = await repository(env, fetcher).publish({ ...data, message: "Publish personal site content" });
    return json({ ...result, content: data.content });
  }
  if (path === "/api/notion/preview" && request.method === "POST") {
    const body = await request.json();
    return json(await notionClient(env, fetcher).read(body?.page));
  }
  if (path === "/api/notion/search" && request.method === "POST") {
    const { query } = await request.json();
    if (typeof query !== "string" || query.length > 200) {
      throw new AdminError(400, "Notion 搜索词格式有误。");
    }
    return json({ pages: await notionClient(env, fetcher).search(query.trim()) });
  }
  throw new AdminError(404, "找不到该操作。");
}

export function createApp(fetcher = (...args) => fetch(...args)) {
  return {
    async fetch(request, env) {
      const path = new URL(request.url).pathname;
      if (path.startsWith("/api/")) {
        try {
          return await api(request, env, fetcher, path);
        } catch (error) {
          if (error instanceof AdminError) return json({ error: error.message }, { status: error.status });
          if (error instanceof SyntaxError) return json({ error: "请求数据格式有误。" }, { status: 400 });
          console.error("Admin API request failed", { route: path, type: error.name });
          return json({ error: "后台暂时无法完成请求，请稍后重试。" }, { status: 500 });
        }
      }
      if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405, headers });
      const asset = await env.ASSETS.fetch(request);
      const response = new Response(asset.body, asset);
      for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      return response;
    }
  };
}

export default createApp();
