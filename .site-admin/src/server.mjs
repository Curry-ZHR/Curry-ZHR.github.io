import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const assets = new Map([
  ["/", ["_includes/admin.html", "text/html; charset=utf-8"]],
  ["/admin.css", ["admin/admin.css", "text/css; charset=utf-8"]],
  ["/admin.js", ["admin/admin.js", "text/javascript; charset=utf-8"]],
  ["/limits.mjs", ["admin/limits.mjs", "text/javascript; charset=utf-8"]]
]);

async function staticAsset(request) {
  const match = assets.get(new URL(request.url).pathname);
  if (!match) return new Response("Not found", { status: 404 });
  const [file, type] = match;
  const body = request.method === "HEAD" ? null : await readFile(new URL(`../../${file}`, import.meta.url));
  return new Response(body, { headers: { "Content-Type": type } });
}

function rateLimit(limit) {
  const windows = new Map();
  return {
    async limit({ key }) {
      const now = Date.now();
      for (const [name, entry] of windows) {
        if (entry.expiry <= now) windows.delete(name);
      }
      const entry = windows.get(key) ?? { expiry: now + 60000, count: 0 };
      entry.count += 1;
      windows.set(key, entry);
      return { success: entry.count <= limit };
    }
  };
}

export function createAdminServer(app, settings) {
  const env = {
    ...settings,
    LOGIN_LIMIT: rateLimit(5),
    ACCOUNT_LIMIT: rateLimit(25),
    ASSETS: { fetch: staticAsset }
  };

  return createServer(async (incoming, outgoing) => {
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (value === undefined) continue;
        headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      headers.set("X-Admin-Client", incoming.socket.remoteAddress || "local");
      const url = new URL(env.ADMIN_ORIGIN);
      const queryStart = incoming.url.indexOf("?");
      url.pathname = queryStart < 0 ? incoming.url : incoming.url.slice(0, queryStart);
      url.search = queryStart < 0 ? "" : incoming.url.slice(queryStart);
      const options = { headers, method: incoming.method };
      if (!["GET", "HEAD"].includes(incoming.method)) {
        options.body = Readable.toWeb(incoming);
        options.duplex = "half";
      }
      const request = new Request(url, options);
      const response = await app.fetch(request, env);
      for (const [key, value] of response.headers) outgoing.setHeader(key, value);
      outgoing.statusCode = response.status;
      if (response.body && incoming.method !== "HEAD") await pipeline(Readable.fromWeb(response.body), outgoing);
      else outgoing.end();
    } catch (error) {
      if (outgoing.destroyed) return;
      if (outgoing.headersSent) outgoing.destroy();
      else {
        outgoing.writeHead(500, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        outgoing.end("后台暂时无法完成该请求。");
      }
      console.error("HTTP request failed", { type: error.name });
    }
  });
}
