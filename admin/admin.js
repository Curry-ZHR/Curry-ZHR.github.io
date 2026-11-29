const $ = (id) => document.getElementById(id);
const githubMode = location.pathname.replace(/\/$/, "").endsWith("/admin");
let githubApi;
const state = {
  active: "profile", revision: "", content: null, session: null, uploads: new Map(), dirty: false, busy: false
};

const sections = {
  profile: {
    label: "个人简介", description: "修改首页标题、简介、封面和简历。",
    fields: [["name", "英文姓名"], ["chineseName", "中文姓名"], ["headline", "首页副标题"],
      ["bio", "简介", "long", "段落之间留一空行。用 **粗体** 标记需要强调的文字。"],
      ["heroDesktop", "桌面封面", "image"], ["heroMobile", "手机封面", "image"], ["resume", "简历 PDF", "pdf"]]
  },
  experience: {
    label: "经历", description: "维护实习、研究和工作经历。",
    fields: [["role", "职位"], ["organization", "机构"], ["period", "时间"],
      ["highlights", "主要工作", "lines", "每行一项。"], ["image", "配图", "image"], ["imageAlt", "图片描述"]]
  },
  education: {
    label: "教育", description: "维护教育背景和专业。",
    fields: [["text", "教育经历", "long", "支持 **粗体**。"], ["tag", "标签"],
      ["image", "配图", "image"], ["imageAlt", "图片描述"]]
  },
  awards: {
    label: "奖项", description: "维护竞赛和荣誉。",
    fields: [["text", "奖项描述", "long", "支持 **粗体**。"], ["image", "配图", "image"], ["imageAlt", "图片描述"]]
  },
  publications: {
    label: "论文", description: "维护论文、作者、发表信息和链接。",
    fields: [["title", "标题"], ["status", "状态"], ["authors", "作者", "long", "支持 **粗体**。"],
      ["venue", "会议或期刊"], ["summary", "摘要", "long"], ["image", "配图", "image"],
      ["imageAlt", "图片描述"], ["links", "论文、项目页或代码", "links"]]
  },
  projects: {
    label: "精选项目", description: "展示个人项目、研究演示或开源代码。",
    fields: [["title", "标题"], ["status", "标签"], ["summary", "项目介绍", "long"],
      ["image", "配图", "image"], ["imageAlt", "图片描述"], ["links", "项目链接", "links"]]
  },
  updates: {
    label: "动态", description: "记录论文接收、项目发布和近期动态。",
    fields: [["title", "标题"], ["date", "日期", "text", "格式为 YYYY-MM-DD 或 YYYY-MM。"],
      ["summary", "内容", "long"], ["image", "配图", "image"], ["imageAlt", "图片描述"], ["links", "链接", "links"]]
  },
  life: {
    label: "生活日常", description: "记录生活片段、照片、阅读或兴趣。",
    fields: [["title", "标题"], ["date", "日期", "date"], ["category", "分类"], ["summary", "正文", "long"],
      ["image", "配图", "image"], ["imageAlt", "图片描述"], ["links", "链接", "links"]]
  },
  notes: {
    label: "笔记", description: "添加公开笔记，链接 Notion，或预览并导入选定页面。",
    fields: [["title", "标题"], ["date", "日期", "date"], ["summary", "简介", "long"], ["notionUrl", "公开 Notion 原文链接", "url"],
      ["image", "封面", "image"], ["imageAlt", "图片描述"], ["links", "相关链接", "links"]]
  },
  contact: {
    label: "联系方式", description: "更新公开邮箱、学术主页和其他链接。",
    fields: [["email", "公开邮箱", "email"], ["github", "GitHub 主页", "url"],
      ["scholar", "Google Scholar", "url"], ["links", "其他联系方式", "links"]]
  }
};

function element(tag, { text, className, ...attributes } = {}, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function button(label, onClick, className) {
  const node = element("button", { type: "button", text: label, className });
  node.addEventListener("click", onClick);
  return node;
}

function message(node, value, isError = false) {
  node.textContent = value;
  node.dataset.error = String(isError);
}

function updateControls() {
  $("publish").disabled = state.busy || !state.dirty || !state.session?.publishEnabled;
}

function markDirty() {
  state.dirty = true;
  message($("publish-status"), state.session.publishEnabled ? "修改尚未发布。" : "发布凭据尚未配置。");
  updateControls();
}

async function api(path, { json, form } = {}) {
  if (githubMode) {
    githubApi ??= (await import("./github-admin.mjs")).githubAdmin();
    return githubApi(path, { json, form });
  }
  const headers = {};
  if (json !== undefined || form) headers["X-Site-Admin"] = "1";
  if (json !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/" + path, {
    method: json !== undefined || form ? "POST" : "GET",
    headers,
    body: form ?? (json !== undefined ? JSON.stringify(json) : undefined)
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "后台请求失败。");
    error.status = response.status;
    throw error;
  }
  return data;
}

function showLogin(error = "") {
  $("boot-status").hidden = true;
  $("dashboard").hidden = true;
  $("login-screen").hidden = false;
  message($("login-status"), error, Boolean(error));
  const form = $("login-form");
  const field = githubMode ? form.elements.githubToken
    : form.elements.username.value ? form.elements.password : form.elements.username;
  field.focus();
}

function inputField(record, [key, label, type = "text", help], onEdit = markDirty) {
  const input = type === "long" || type === "lines"
    ? element("textarea")
    : element("input", { type, spellcheck: type === "url" ? "false" : undefined });
  input.value = type === "lines" ? (record[key] ?? []).join("\n") : record[key] ?? "";
  input.addEventListener("input", () => {
    record[key] = type === "lines" ? input.value.split("\n").map((line) => line.trim()).filter(Boolean) : input.value;
    onEdit();
  });
  return element("label", { text: label }, input, ...(help ? [element("span", { className: "field-help", text: help })] : []));
}

function linkFields(record, key, label) {
  const group = element("div", { className: "link-list" });
  record[key] ??= [];
  function render() {
    group.replaceChildren(element("p", { className: "links-header", text: label }));
    for (const [index, link] of record[key].entries()) {
      group.append(element("div", { className: "link-row" },
        inputField(link, ["label", "名称"]), inputField(link, ["url", "链接地址", "url"]),
        button("移除链接", () => { record[key].splice(index, 1); markDirty(); render(); })
      ));
    }
    group.append(button("＋ 添加链接", () => {
      record[key].push({ label: "", url: "" });
      markDirty();
      render();
      group.querySelector(".link-row:last-of-type input")?.focus();
    }, "add-button"));
  }
  render();
  return group;
}

function uploadedFiles() {
  const serialized = JSON.stringify(state.content);
  return [...state.uploads].filter(([key]) => serialized.includes('"' + key + '"'));
}

function cleanupUploads(all = false) {
  const retained = all ? new Set() : new Set(uploadedFiles().map(([key]) => key));
  for (const [key, { preview }] of state.uploads) {
    if (retained.has(key)) continue;
    URL.revokeObjectURL(preview);
    state.uploads.delete(key);
  }
}

function fileField(record, key, label, kind) {
  const group = element("div", { className: "link-list" });
  const type = kind === "image" ? ".jpg,.jpeg,.png,.webp,.gif,.avif" : ".pdf";
  const picker = element("input", { type: "file", accept: type });
  const preview = element("div", { className: "link-list" });
  const feedback = element("span", { className: "field-help", role: "status" });
  const labelNode = element("label", { text: label }, picker, feedback);
  const linkRecord = { [key]: record[key]?.startsWith("upload:") ? "" : record[key] };
  const address = inputField(linkRecord, [key, "已有文件路径或 HTTPS 地址"], () => {
    record[key] = linkRecord[key];
    cleanupUploads();
    updatePreview();
    markDirty();
  });

  function updatePreview() {
    const value = record[key];
    const upload = state.uploads.get(value);
    preview.replaceChildren();
    if (!value) return;
    let url;
    try {
      if (/^\/(images|files)\//.test(value) || value.startsWith("https://")) url = new URL(value, state.session.siteUrl);
    } catch {}
    if (kind === "image" && (upload || url)) {
      preview.append(element("img", { className: "file-preview", src: upload?.preview ?? url.href, alt: "" }));
    }
    preview.append(element("span", { className: "field-help file-help", text: upload ? upload.file.name + " · 待发布" : value }));
    preview.append(button("移除文件", () => {
      record[key] = "";
      address.querySelector("input").value = "";
      cleanupUploads();
      updatePreview();
      markDirty();
    }, "add-button"));
  }

  picker.addEventListener("change", () => {
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      message(feedback, "单个文件最多 6 MB。", true);
      return;
    }
    const id = "upload:" + crypto.randomUUID();
    state.uploads.set(id, { file, preview: URL.createObjectURL(file) });
    record[key] = id;
    address.querySelector("input").value = "";
    cleanupUploads();
    updatePreview();
    markDirty();
    message(feedback, "");
  });
  group.append(labelNode, address, preview);
  updatePreview();
  return group;
}

function notionFields(note, renderRecord) {
  const status = element("p", { className: "field-help", role: "status" });
  const list = element("div", { className: "notion-options" });
  const preview = element("div", { className: "link-list" });
  const panel = element("div", { className: "notion-panel" }, element("h2", { text: "Notion 连接" }));
  if (!state.session.notionEnabled) {
    const text = githubMode
      ? "可直接发布公开原文链接。导入正文时，在本机后台连接 Notion、选页并预览。发布后也可在此处编辑。"
      : "可直接发布公开原文链接。配置 Notion 只读集成后，可在这里选页并导入正文。";
    panel.append(element("p", { className: "field-help", text }));
    return panel;
  }
  const input = element("input", { type: "search", placeholder: "搜索已共享页面，或粘贴 Notion 链接" });
  const label = element("label", { text: "选择笔记页面" }, input);
  const search = button("查找", async () => {
    search.disabled = true;
    list.replaceChildren();
    message(status, "正在查询 Notion…");
    try {
      const query = input.value.trim();
      if (query.startsWith("https://") || /^[a-f\d-]{32,36}$/i.test(query)) await loadPreview(query);
      else {
        const { pages } = await api("notion/search", { json: { query } });
        for (const page of pages) {
          list.append(button(page.title, () => loadPreview(page.id)));
        }
        message(status, pages.length ? "选择一页查看预览。" : "没有匹配的页面。请确认页面已连接到只读集成。");
      }
    } catch (error) { message(status, error.message, true); }
    finally { search.disabled = false; }
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") search.click();
  });

  async function loadPreview(page) {
    preview.replaceChildren();
    message(status, "正在读取页面…");
    try {
      const imported = await api("notion/preview", { json: { page } });
      const content = element("div", { className: "notion-preview" });
      for (const block of imported.blocks) {
        const text = block.runs.map((run) => run.text).join("");
        content.append(element("p", { text: text || block.alt || block.url || (block.type === "divider" ? "────────" : "") }));
      }
      preview.replaceChildren(
        element("strong", { text: imported.title }), content,
        button("应用到当前笔记", () => {
          const previousId = note.notionId;
          note.notionId = imported.id;
          note.blocks = imported.blocks;
          if (!note.title) note.title = imported.title;
          if (!note.date) note.date = imported.date;
          if (previousId !== imported.id) note.autoSync = false;
          markDirty();
          renderRecord();
        }, "add-button")
      );
      message(status, imported.skipped.length
        ? "预览省略了部分内容类型，包括 " + imported.skipped.join("、") + "。"
        : "预览完成。应用后可继续编辑，再发布。");
    } catch (error) { message(status, error.message, true); }
  }

  if (note.notionId) {
    const auto = element("input", { type: "checkbox" });
    auto.checked = note.autoSync;
    auto.addEventListener("change", () => { note.autoSync = auto.checked; markDirty(); });
    panel.append(
      element("p", { className: "field-help", text: "已导入 " + note.blocks.length + " 个内容块。" }),
      element("div", { className: "row-actions" },
        button("检查 Notion 更新", () => loadPreview(note.notionId)),
        button("断开导入", () => {
          note.notionId = "";
          note.blocks = [];
          note.autoSync = false;
          markDirty();
          renderRecord();
        })
      ),
      element("label", { className: "checkbox" }, auto,
        "允许在同步任务启用时，每日把这篇笔记的 Notion 正文更新发布到公开站。")
    );
  }
  panel.append(element("div", { className: "inline-search" }, label, search), status, list, preview);
  return panel;
}

function renderFields(record, section, rerender) {
  const panel = element("div", { className: "fieldset" });
  const fields = [...section.fields];
  if (state.active === "experience" && record.text) fields.unshift(["text", "原经历描述", "long"]);
  for (const field of fields) {
    const [key, label, type] = field;
    panel.append(type === "image" || type === "pdf" ? fileField(record, key, label, type)
      : type === "links" ? linkFields(record, key, label)
      : inputField(record, field));
  }
  if (state.active === "notes") panel.append(notionFields(record, rerender));
  return panel;
}

function renderActive(expanded) {
  const section = sections[state.active];
  $("section-title").textContent = section.label;
  $("section-description").textContent = section.description;
  for (const item of $("sections").children) {
    if (item.dataset.section === state.active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  const data = state.content[state.active];
  const editor = $("editor");
  editor.replaceChildren();
  if (!Array.isArray(data)) {
    editor.append(renderFields(data, section, renderActive));
    return;
  }

  for (const [index, record] of data.entries()) {
    const row = element("details", { className: "record" });
    row.open = expanded === index;
    const rowTitle = record.title || record.role || record.text || "新条目";
    row.append(element("summary", { text: rowTitle.replaceAll("**", "") }));
    row.append(renderFields(record, section, () => renderActive(index)));
    const move = (step) => {
      const target = index + step;
      [data[index], data[target]] = [data[target], data[index]];
      markDirty();
      renderActive(target);
    };
    const up = button("上移", () => move(-1));
    const down = button("下移", () => move(1));
    up.disabled = index === 0;
    down.disabled = index === data.length - 1;
    row.append(element("div", { className: "row-actions" }, up, down,
      button("删除条目", () => {
        data.splice(index, 1);
        cleanupUploads();
        markDirty();
        renderActive();
      }, "danger")
    ));
    editor.append(row);
  }
  editor.append(button("＋ 添加条目", () => {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format();
    data.push(["life", "updates", "notes"].includes(state.active) ? { date: state.active === "notes" ? "" : today } : {});
    markDirty();
    renderActive(data.length - 1);
    editor.querySelector("details[open] input")?.focus();
  }, "add-button"));
}

async function loadContent() {
  state.busy = true;
  updateControls();
  message($("publish-status"), "正在读取线上内容…");
  try {
    const { revision, content } = await api("content");
    cleanupUploads(true);
    state.revision = revision;
    state.content = content;
    state.dirty = false;
    $("editor").hidden = false;
    renderActive();
    message($("publish-status"), state.session.publishEnabled ? "已载入公开站内容。" : "已载入内容。发布凭据尚未配置。");
  } catch (error) {
    if (error.status === 401) showLogin(error.message);
    else message($("publish-status"), error.message, true);
  } finally {
    state.busy = false;
    updateControls();
  }
}

async function loadSession() {
  state.session = await api("session");
  if (!state.session.authenticated) return showLogin();
  $("boot-status").hidden = true;
  $("login-screen").hidden = true;
  $("dashboard").hidden = false;
  $("site-link").href = state.session.siteUrl;
  if (state.content && state.dirty) {
    renderActive();
    message($("publish-status"), "已恢复编辑，修改尚未发布。");
    updateControls();
  } else await loadContent();
}

const loginForm = $("login-form");
if (githubMode) {
  $("local-credentials").hidden = true;
  $("github-credentials").hidden = false;
  loginForm.elements.username.disabled = true;
  loginForm.elements.password.disabled = true;
  loginForm.elements.githubToken.disabled = false;
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector("button");
  submit.disabled = true;
  message($("login-status"), "正在登录…");
  try {
    const fields = Object.fromEntries(new FormData(form));
    form.elements.password.value = "";
    form.elements.githubToken.value = "";
    await api("login", { json: fields });
    await loadSession();
  } catch (error) {
    showLogin(error.message);
  } finally { submit.disabled = false; }
});

$("logout").addEventListener("click", async () => {
  if (state.busy || (state.dirty && !confirm("退出并放弃未发布的修改？"))) return;
  try {
    await api("logout", { json: {} });
    cleanupUploads(true);
    state.content = null;
    state.dirty = false;
    $("editor").replaceChildren();
    showLogin();
  } catch (error) { message($("publish-status"), error.message, true); }
});

$("refresh").addEventListener("click", () => {
  if (state.busy || (state.dirty && !confirm("重新载入会放弃未发布的修改。继续吗？"))) return;
  loadContent();
});

for (const [id, section] of Object.entries(sections)) {
  const control = button(section.label, () => {
    if (!state.content || state.busy) return;
    state.active = id;
    renderActive();
  });
  control.dataset.section = id;
  $("sections").append(control);
}

$("publish").addEventListener("click", () => {
  const dialog = $("confirm-publish");
  dialog.returnValue = "cancel";
  dialog.showModal();
});
$("confirm-publish").addEventListener("close", async (event) => {
  if (event.currentTarget.returnValue !== "publish" || state.busy) return;
  const files = uploadedFiles();
  if (files.length > 8 || files.reduce((sum, [, { file }]) => sum + file.size, 0) > 15 * 1024 * 1024) {
    message($("publish-status"), "一次最多 8 个文件，总计 15 MB。请分批发布。", true);
    return;
  }
  const form = new FormData();
  form.set("site", JSON.stringify(state.content));
  form.set("revision", state.revision);
  for (const [key, { file }] of files) form.set(key, file);
  state.busy = true;
  $("workspace").inert = true;
  updateControls();
  message($("publish-status"), "正在提交到 GitHub…");
  try {
    const result = await api("publish", { form });
    cleanupUploads(true);
    state.revision = result.revision;
    state.content = result.content;
    state.dirty = false;
    renderActive();
    message($("publish-status"), result.published ? "已提交。GitHub Pages 构建完成后，公开站将显示更新。" : "公开站已是此版本。");
  } catch (error) {
    if (error.status === 401) showLogin("登录已过期。重新登录可继续编辑。");
    else message($("publish-status"), error.message, true);
  } finally {
    state.busy = false;
    $("workspace").inert = false;
    updateControls();
  }
});

window.addEventListener("beforeunload", (event) => {
  if (state.dirty) event.preventDefault();
});

loadSession().catch((error) => showLogin(error.message));
