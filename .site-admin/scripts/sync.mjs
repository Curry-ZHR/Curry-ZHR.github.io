import { siteConfig } from "../src/config.mjs";
import { syncSelectedNotes } from "../src/sync.mjs";

const env = siteConfig(process.env);
if (!env.NOTION_TOKEN || !env.GITHUB_TOKEN) {
  console.log("Notion synchronization awaits repository secrets.");
} else {
  const result = await syncSelectedNotes(env);
  console.log(`Notion sync: ${result.synced} updated, ${result.failed || 0} failed.`);
  if (result.failed) process.exitCode = 1;
}
