import { notionClient } from "./notion.mjs";
import { repository } from "./repository.mjs";
import { normalizeSite } from "./schema.mjs";

export async function syncSelectedNotes(env, fetcher = fetch) {
  if (!env.NOTION_TOKEN || !env.GITHUB_TOKEN) return { published: false, synced: 0 };
  const repo = repository(env, fetcher);
  const { content, revision } = await repo.read();
  const selected = content.notes.filter((note) => note.autoSync && note.notionId);
  if (!selected.length) return { published: false, synced: 0 };
  const notion = notionClient(env, fetcher, 32);
  let synced = 0;
  let failed = 0;
  for (const note of selected) {
    if (notion.remaining() < 2) break;
    try {
      const latest = await notion.read(note.notionId);
      if (JSON.stringify(note.blocks) === JSON.stringify(latest.blocks)) continue;
      note.blocks = latest.blocks;
      synced += 1;
    } catch (error) {
      failed += 1;
      console.warn("Notion note sync failed", { status: error.status ?? 500 });
    }
  }
  if (!synced) return { published: false, synced, failed };
  const result = await repo.publish({
    revision, content: normalizeSite(content), message: "Sync selected public Notion notes"
  });
  return { ...result, synced, failed };
}
