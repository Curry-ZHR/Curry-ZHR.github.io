import { AdminError, NOTE_BLOCKS, notionPageId, noteBlocks } from "../../admin/schema.mjs";

const API = "https://api.notion.com/v1";
const MAX_BLOCKS = 250;

function publicUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && url.href.length <= 2048) {
      return url.href;
    }
  } catch {}
  return "";
}

function runs(richText = []) {
  return richText.map((item) => ({
    text: item.plain_text ?? item.text?.content ?? "",
    url: publicUrl(item.href),
    bold: item.annotations?.bold === true,
    italic: item.annotations?.italic === true,
    code: item.annotations?.code === true
  }));
}

function titleOf(page) {
  for (const property of Object.values(page.properties ?? {})) {
    if (property.type === "title") return runs(property.title).map(({ text }) => text).join("").trim();
  }
  return "";
}

export function notionClient(env, fetcher = fetch, maxRequests = 30) {
  let nextRequest = 0;
  async function request(path, body, retry = true) {
    if (!env.NOTION_TOKEN) throw new AdminError(503, "Notion 导入需要先配置只读集成，并将所选页面共享给它。");
    const scheduled = Math.max(Date.now(), nextRequest);
    nextRequest = scheduled + 350;
    if (scheduled > Date.now()) await new Promise((resolve) => setTimeout(resolve, scheduled - Date.now()));
    let result;
    try {
      result = await fetcher(API + path, {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${env.NOTION_TOKEN}`,
          "Notion-Version": "2025-09-03",
          ...(body ? { "Content-Type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(12_000)
      });
    } catch {
      throw new AdminError(502, "暂时无法连接 Notion，请重试。");
    }
    if (result.status === 404) throw new AdminError(404, "Notion 页面无法读取。请在页面里将只读集成添加为连接。");
    if (result.status === 401 || result.status === 403) throw new AdminError(502, "Notion 拒绝了访问。请检查集成凭据和页面权限。");
    if (result.status === 429 && retry) {
      const delay = Number(result.headers.get("Retry-After") || 1);
      if (delay >= 0 && delay <= 10) {
        nextRequest = Math.max(nextRequest, Date.now() + delay * 1000);
        return request(path, body, false);
      }
    }
    if (!result.ok) throw new AdminError(502, `Notion 请求失败（${result.status}）。`);
    return result.json();
  }

  async function search(query) {
    const result = await request("/search", {
      ...(query ? { query } : {}),
      filter: { value: "page", property: "object" },
      page_size: 30
    });
    return result.results.filter((page) => !page.archived && !page.in_trash).map((page) => ({
      id: notionPageId(page.id),
      title: titleOf(page).slice(0, 300) || "未命名页面"
    }));
  }

  async function read(value) {
    const id = notionPageId(value);
    const blocks = [];
    const skipped = new Set();
    let requests = 0;
    function get(path) {
      if (requests >= maxRequests) throw new AdminError(413, "笔记嵌套内容过多。请缩短笔记或改用公开原文链接。");
      requests += 1;
      return request(path);
    }

    async function children(blockId, depth = 0) {
      let cursor = "";
      do {
        const page = await get(`/blocks/${blockId}/children?page_size=100${cursor}`);
        for (const block of page.results) {
          if (blocks.length >= MAX_BLOCKS) {
            throw new AdminError(413, "单篇笔记最多可导入 250 个内容块。");
          }
          const data = block[block.type];
          if (block.type === "image") {
            // Notion-hosted signed files expire. Only mirror durable external image URLs.
            const url = data.type === "external" ? publicUrl(data.external.url) : "";
            if (url) {
              blocks.push({ type: "image", depth, url, runs: runs(data.caption),
                alt: runs(data.caption).map(({ text }) => text).join("").slice(0, 240) });
            } else skipped.add("Notion 托管的图片");
          } else if (["bookmark", "link_preview", "embed"].includes(block.type) && publicUrl(data.url)) {
            blocks.push({ type: "link", depth, url: publicUrl(data.url), runs: runs(data.caption) });
          } else if (NOTE_BLOCKS.includes(block.type)) {
            if (block.type === "divider" || data.rich_text?.length) {
              blocks.push({ type: block.type, depth, checked: data.checked, runs: runs(data.rich_text) });
            }
          } else if (!["column_list", "column", "toggle"].includes(block.type)) {
            skipped.add(block.type);
          } else if (data.rich_text?.length) {
            blocks.push({ type: "paragraph", depth, runs: runs(data.rich_text) });
          }
          // Linked pages and databases are separate publishing decisions.
          if (block.has_children && !["child_page", "child_database", "synced_block"].includes(block.type)) {
            if (depth < 4) await children(block.id, depth + 1);
            else skipped.add("更深层的嵌套内容");
          }
        }
        cursor = page.has_more && page.next_cursor ? `&start_cursor=${encodeURIComponent(page.next_cursor)}` : "";
      } while (cursor);
    }

    const page = await get(`/pages/${id}`);
    if (page.archived || page.in_trash) throw new AdminError(400, "该 Notion 页面已归档或移入回收站。");
    await children(id);
    return {
      id,
      title: titleOf(page).slice(0, 300) || "Notion 笔记",
      date: page.created_time?.slice(0, 10) || "",
      blocks: noteBlocks(blocks),
      skipped: [...skipped]
    };
  }

  return { read, search };
}
