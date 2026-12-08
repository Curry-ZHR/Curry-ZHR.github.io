import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { createApp } from "../src/index.mjs";
import { passwordVerifier } from "../src/auth.mjs";
import { createAdminServer } from "../src/server.mjs";
import { syncSelectedNotes } from "../src/sync.mjs";
import { normalizeSite } from "../../admin/schema.mjs";
import { preparePublication } from "../../admin/publish.mjs";

const oldRevision = "a".repeat(40);
const newRevision = "b".repeat(40);
const notionId = "1234abcd567844448000feedcafe0000";
const password = randomBytes(20).toString("base64url");
const settings = {
  ADMIN_USERNAME: "Harry", ADMIN_PASSWORD: password, SESSION_SECRET: randomBytes(40).toString("base64url"),
  GITHUB_REPOSITORY: "Curry-ZHR/Curry-ZHR.github.io", GITHUB_BRANCH: "master", GITHUB_TOKEN: "test-github",
  NOTION_TOKEN: "test-notion", SITE_URL: "https://curry-zhr.github.io"
};
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGoEAAAAASUVORK5CYII=", "base64");

function fakeSources() {
  let revision = oldRevision;
  let pendingTree;
  let site;
  let changedNotion = "**Morning notes**";
  const writes = [];

  async function fetcher(target, options) {
    const url = new URL(target);
    if (url.hostname === "api.notion.com") {
      assert.equal(options.headers.Authorization, "Bearer test-notion");
      const title = { title: { type: "title", title: [{ plain_text: "Notebook" }] } };
      const page = { id: notionId, properties: title, created_time: "2026-11-17T00:00:00.000Z" };
      if (url.pathname === "/v1/search") return Response.json({ results: [page] });
      if (url.pathname === "/v1/pages/" + notionId) return Response.json(page);
      if (url.pathname === "/v1/blocks/" + notionId + "/children") return Response.json({
        results: [
          { type: "paragraph", paragraph: { rich_text: [{ plain_text: changedNotion, annotations: { bold: true } }] } },
          { type: "image", image: { type: "file" } }
        ],
        has_more: false
      });
      assert.fail("Unexpected Notion request");
    }
    assert.equal(url.hostname, "api.github.com");
    assert.equal(options.headers.Authorization, "Bearer test-github");
    const route = url.pathname.replace("/repos/Curry-ZHR/Curry-ZHR.github.io", "");
    if (route === "/git/ref/heads/master") return Response.json({ object: { sha: revision } });
    if (route.startsWith("/contents/")) {
      const file = route.slice("/contents/".length);
      if (file === "_data/homepage/managed.json") {
        return site ? Response.json({ encoding: "base64", content: Buffer.from(JSON.stringify(site)).toString("base64") })
          : Response.json({}, { status: 404 });
      }
      const content = await readFile(new URL("../../" + file, import.meta.url));
      return Response.json({ encoding: "base64", content: content.toString("base64") });
    }
    if (route.startsWith("/git/commits/")) return Response.json({ tree: { sha: "old-tree" } });
    const body = JSON.parse(options.body);
    writes.push({ route, body });
    if (route === "/git/blobs") return Response.json({ sha: "upload-blob" });
    if (route === "/git/trees") { pendingTree = body.tree; return Response.json({ sha: "new-tree" }); }
    if (route === "/git/commits") return Response.json({ sha: newRevision });
    if (route === "/git/refs/heads/master") {
      assert.equal(body.force, false);
      revision = body.sha;
      site = JSON.parse(pendingTree.find(({ path }) => path === "_data/homepage/managed.json").content);
      return Response.json({});
    }
    assert.fail("Unexpected GitHub request");
  }
  return { fetcher, writes, changeNotion(value) { changedNotion = value; }, published: () => site };
}

async function start(t, source) {
  // Reserve an ephemeral port, then supply the real origin used by a browser.
  const server = createAdminServer(createApp(source.fetcher), {
    ...settings, get ADMIN_ORIGIN() { return "http://127.0.0.1"; }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + server.address().port;
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const post = (path, value, cookie, origin = "http://127.0.0.1") => {
    const form = value instanceof FormData;
    return fetch(endpoint + "/api/" + path, {
      method: "POST",
      headers: {
        Origin: origin, "X-Site-Admin": "1",
        ...(form ? {} : { "Content-Type": "application/json" }),
        ...(cookie ? { Cookie: cookie } : {})
      },
      body: form ? value : JSON.stringify(value)
    });
  };
  const logIn = async () => {
    const reply = await post("login", { username: "Harry", password });
    assert.equal(reply.status, 200);
    const header = reply.headers.get("Set-Cookie");
    assert.match(header, /HttpOnly; SameSite=Strict/);
    return header.split(";")[0];
  };
  return { endpoint, post, logIn };
}

test("private login, legacy content, media, Notion and one Git ref publication", async (t) => {
  const source = fakeSources();
  const { endpoint, post, logIn } = await start(t, source);
  assert.equal((await fetch(endpoint + "/api/content")).status, 401);
  assert.equal((await fetch(endpoint)).headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal((await fetch(endpoint + "/src/auth.mjs")).status, 404);
  assert.equal((await post("login", { username: "Harry", password }, null, "https://unrelated.example")).status, 403);
  assert.equal((await post("login", { username: "Harry", password: "wrong" })).status, 401);
  const cookie = await logIn();

  const read = await fetch(endpoint + "/api/content", { headers: { Cookie: cookie } });
  assert.equal(read.status, 200);
  const { revision, content } = await read.json();
  assert.equal(revision, oldRevision);
  assert.equal(content.profile.name, "Harry Zhang");
  assert.equal(content.experience.find((item) => item.organization === "Biel Crystal DataLab").period, "2024.07-2025.06");
  assert.equal(content.publications.length, 2);
  assert.equal(content.projects.length, 2);
  assert.equal(content.life.length, 0);

  const search = await post("notion/search", { query: "Notebook" }, cookie);
  assert.deepEqual(await search.json(), { pages: [{ id: notionId, title: "Notebook" }] });
  const result = await post("notion/preview", { page: "https://example.notion.site/Notebook-" + notionId }, cookie);
  assert.equal(result.status, 200);
  const imported = await result.json();
  assert.equal(imported.title, "Notebook");
  assert.deepEqual(imported.skipped, ["Notion 托管的图片"]);
  assert.equal(imported.blocks[0].runs[0].bold, true);
  assert.equal(source.writes.length, 0);

  const marker = "upload:" + randomUUID();
  content.life.push({ title: "A weekend walk", date: "2026-11-29", image: marker, imageAlt: "Mountain path" });
  const copiedNotionUrl = `https://app.notion.com/p/Notebook-${notionId}?source=copy_link`;
  content.notes.push({ notionUrl: copiedNotionUrl, autoSync: true });
  function form(data, file = png) {
    const payload = new FormData();
    payload.set("site", JSON.stringify(data));
    payload.set("revision", revision);
    payload.set(marker, new Blob([file], { type: "image/png" }), "walk.png");
    return payload;
  }

  const invalid = structuredClone(content);
  invalid.life[0].links = [{ label: "Link", url: "javascript:alert(1)" }];
  assert.equal((await post("publish", form(invalid), cookie)).status, 400);
  assert.equal((await post("publish", form(content, Buffer.from("<svg/>")), cookie)).status, 415);
  assert.equal(source.writes.length, 0);

  const published = await post("publish", form(content), cookie);
  assert.equal(published.status, 200);
  const output = await published.json();
  assert.equal(output.published, true);
  assert.match(output.content.life[0].photos[0].image, /^\/images\/uploads\/[a-f0-9]{32}\.png$/);
  assert.equal(output.content.life[0].photos[0].imageAlt, "Mountain path");
  assert.equal(output.content.notes[0].notionId, notionId);
  assert.equal(output.content.notes[0].notionUrl, copiedNotionUrl);
  assert.deepEqual(source.writes.map(({ route }) => route),
    ["/git/blobs", "/git/trees", "/git/commits", "/git/refs/heads/master"]);
  assert.equal(source.writes[1].body.tree.length, 2);
  assert.deepEqual(Buffer.from(source.writes[0].body.content, "base64"), png);

  const stale = await post("publish", form(content), cookie);
  assert.equal(stale.status, 409);
  assert.equal(source.writes.length, 4);
  source.changeNotion("Updated source text");
  const synced = await syncSelectedNotes(settings, source.fetcher);
  assert.equal(synced.synced, 1);
  assert.equal(source.published().notes[0].blocks[0].runs[0].text, "Updated source text");
  assert.equal(source.published().notes[0].notionTitle, "Notebook");
  assert.equal(source.published().notes[0].date, "2026-11-17");
  assert.equal(source.published().life[0].title, "A weekend walk");

  const logout = await post("logout", {}, cookie);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
});

test("a life post with nine photos can be published without a headline", async () => {
  const form = new FormData();
  form.set("revision", oldRevision);
  const photos = Array.from({ length: 9 }, (_value, index) => {
    const marker = "upload:" + randomUUID();
    form.set(marker, new Blob([png, Uint8Array.of(index)], { type: "image/png" }), `walk-${index}.png`);
    return { image: marker };
  });
  const content = {
    version: 2, profile: { name: "Harry", headline: "Robotics" }, contact: {},
    life: [{ date: "2026-12-08", photos }, { date: "2026-12-07", summary: "Text-only post." }]
  };
  form.set("site", JSON.stringify(content));
  const data = await preparePublication(form);
  assert.equal(data.content.life[0].title, "");
  assert.equal(data.content.life[0].photos.length, 9);
  assert.equal(data.content.life[1].summary, "Text-only post.");
  assert.equal(data.attachments.length, 9);
  const pasted = data.content.life[0];
  pasted.photos.push({ image: "/images/photo.png" });
  assert.throws(() => normalizeSite(data.content), { status: 400 });
});

test("Codespaces interactions set secure host-only cookies", async () => {
  const app = createApp();
  const origin = "https://example-8787.app.github.dev";
  const allow = { limit: async () => ({ success: true }) };
  const env = { ...settings, ADMIN_PASSWORD: undefined, ADMIN_PASSWORD_HASH: await passwordVerifier(password),
    ADMIN_ORIGIN: origin, LOGIN_LIMIT: allow, ACCOUNT_LIMIT: allow };
  const response = await app.fetch(new Request("http://localhost:8787/api/login", {
    method: "POST",
    headers: { Origin: origin, "X-Site-Admin": "1" },
    body: JSON.stringify({ username: "Harry", password })
  }), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /^__Host-harry_admin=.*; Secure$/);
});
