import { IMAGE_EXTENSIONS, LIFE_PHOTO_LIMIT, UPLOAD_FILE_LIMIT, UPLOAD_FILE_MB, UPLOAD_FILE_BYTES, UPLOAD_TOTAL_BYTES } from "./limits.mjs";

const $ = (id) => document.getElementById(id);
const githubMode = location.pathname.replace(/\/$/, "").endsWith("/admin");
const defaultAccount = "Harry947";
let githubApi;
let tokenLogin = false;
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
    label: "奖项", description: "添加获奖文字和奖状。奖状会显示在同一张卡片的文字下方。",
    fields: [["text", "奖项描述", "long", "支持 **粗体**。"], ["image", "奖状图片（可选）", "image"], ["imageAlt", "奖状图片描述"]]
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
    label: "动态", description: "记录职业变动、工作项目和论文进展。",
    fields: [["title", "标题"], ["category", "动态类型", [
      ["", "请选择"], ["career", "职业变动"], ["project", "工作项目"], ["publication", "论文进展"]
    ]], ["date", "日期", "text", "格式为 YYYY-MM-DD 或 YYYY-MM。"],
      ["summary", "内容", "long"], ["image", "配图", "image"], ["imageAlt", "图片描述"], ["links", "链接", "links"]]
  },
  life: {
    label: "生活日常", description: "分享一段文字或几张照片。"
  },
  notes: {
    label: "笔记", description: "粘贴要公开的 Notion 页面链接。",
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
    githubApi ??= (await import("./github-admin.mjs?v=accounts-life-1")).githubAdmin();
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
  const field = tokenLogin ? form.elements.githubToken
    : form.elements.username.value ? form.elements.password : form.elements.username;
  field.focus();
}

function inputField(record, [key, label, type = "text", help], onEdit = markDirty) {
  let input;
  if (Array.isArray(type)) {
    input = element("select", {}, ...type.map(([value, text]) => element("option", { value, text })));
  } else {
    input = type === "long" || type === "lines" ? element("textarea")
      : element("input", { type, spellcheck: type === "url" ? "false" : undefined });
  }
  input.value = type === "lines" ? (record[key] ?? []).join("\n") : record[key] ?? "";
  input.addEventListener(Array.isArray(type) ? "change" : "input", () => {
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

function stageUpload(file) {
  const id = "upload:" + crypto.randomUUID();
  state.uploads.set(id, { file, preview: URL.createObjectURL(file) });
  return id;
}

function mediaPreview(value) {
  const upload = state.uploads.get(value);
  if (upload) return upload.preview;
  try {
    if (/^\/(images|files)\//.test(value) || value.startsWith("https://")) {
      return new URL(value, state.session.siteUrl).href;
    }
  } catch {}
  return "";
}

function fileField(record, key, label, kind) {
  const group = element("div", { className: "link-list" });
  const type = kind === "image" ? IMAGE_EXTENSIONS : ".pdf";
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
    const url = mediaPreview(value);
    if (kind === "image" && url) {
      preview.append(element("img", { className: "file-preview", src: url, alt: "" }));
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
    if (file.size > UPLOAD_FILE_BYTES) {
      message(feedback, `单个文件最多 ${UPLOAD_FILE_MB} MB。`, true);
      return;
    }
    record[key] = stageUpload(file);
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

function lifeFields(record) {
  record.photos ??= [];
  const panel = element("div", { className: "fieldset life-composer" });
  const body = inputField(record, ["summary", "正文", "long"]);
  body.querySelector("textarea").placeholder = "写下这一刻……";
  const grid = element("div", { className: "composer-photos" });
  const feedback = element("p", { className: "field-help", role: "status" });
  const photoDetails = element("div", { className: "composer-options" });
  const urlInput = element("input", { type: "text", placeholder: "HTTPS 地址或站内图片路径" });
  const urlLabel = element("label", { text: "图片地址" }, urlInput);
  const addUrl = button("添加图片链接", () => {
    const image = urlInput.value.trim();
    if (!mediaPreview(image)) {
      message(feedback, "请输入有效的 HTTPS 图片地址或站内图片路径。", true);
      return;
    }
    record.photos.push({ image, imageAlt: "" });
    urlInput.value = "";
    markDirty();
    renderPhotos();
  });
  const photoLink = element("div", { className: "inline-search" }, urlLabel, addUrl);
  const details = element("details", { className: "composer-details" },
    element("summary", { text: "日期和其他信息" }),
    element("div", { className: "composer-options" },
      inputField(record, ["date", "日期", record.date?.length === 7 ? "text" : "date"]),
      inputField(record, ["title", "标题（可选）"]),
      inputField(record, ["category", "分类（可选）"]),
      linkFields(record, "links", "链接"),
      photoLink, photoDetails));

  function renderPhotos() {
    grid.replaceChildren();
    photoDetails.replaceChildren();
    for (const [index, photo] of record.photos.entries()) {
      const tile = element("div", { className: "composer-photo" },
        element("img", { src: mediaPreview(photo.image) || undefined, alt: photo.imageAlt || "" }));
      const remove = button("×", () => {
        record.photos.splice(index, 1);
        cleanupUploads();
        markDirty();
        renderPhotos();
      }, "photo-remove");
      remove.setAttribute("aria-label", `移除第 ${index + 1} 张照片`);
      const order = element("div", { className: "photo-order" });
      for (const [step, arrow, direction] of [[-1, "←", "前移"], [1, "→", "后移"]]) {
        const next = index + step;
        const control = button(arrow, () => {
          [record.photos[index], record.photos[next]] = [record.photos[next], record.photos[index]];
          markDirty();
          renderPhotos();
        });
        control.setAttribute("aria-label", `第 ${index + 1} 张照片${direction}`);
        control.disabled = next < 0 || next >= record.photos.length;
        order.append(control);
      }
      tile.append(remove, order);
      grid.append(tile);
      photoDetails.append(inputField(photo, ["imageAlt", `第 ${index + 1} 张照片的描述（可选）`], () => {
        tile.querySelector("img").alt = photo.imageAlt;
        markDirty();
      }));
    }
    const remaining = LIFE_PHOTO_LIMIT - record.photos.length;
    photoLink.hidden = remaining === 0;
    message(feedback, `已选 ${record.photos.length}/${LIFE_PHOTO_LIMIT} 张 · 单张最多 ${UPLOAD_FILE_MB} MB`);
    if (!remaining) return;

    const picker = element("input", { type: "file", accept: IMAGE_EXTENSIONS, multiple: "", "aria-label": "添加照片" });
    const add = element("label", { className: "composer-add" }, picker,
      element("span", { text: "+", "aria-hidden": "true" }), element("span", { text: "添加照片" }));
    picker.addEventListener("change", () => {
      const files = [...picker.files];
      picker.value = "";
      if (!files.length) return;
      if (files.length > remaining) {
        message(feedback, `这条日常还可以添加 ${remaining} 张照片。请重新选择。`, true);
        return;
      }
      const tooLarge = files.find((file) => file.size > UPLOAD_FILE_BYTES);
      if (tooLarge) {
        message(feedback, `${tooLarge.name} 超过 ${UPLOAD_FILE_MB} MB。`, true);
        return;
      }
      record.photos.push(...files.map((file) => ({ image: stageUpload(file), imageAlt: "" })));
      markDirty();
      renderPhotos();
    });
    grid.append(add);
  }

  panel.append(body, grid, feedback, details);
  renderPhotos();
  return panel;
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
  if (state.active === "life") return lifeFields(record);
  const panel = element("div", { className: "fieldset" });
  const fields = [...section.fields];
  if (state.active === "notes" && githubMode) {
    const auto = element("input", { type: "checkbox" });
    auto.checked = record.autoSync === true;
    auto.addEventListener("change", () => { record.autoSync = auto.checked; markDirty(); });
    const optional = element("div", { className: "composer-options" });
    for (const field of fields.filter(([key]) => key !== "notionUrl")) {
      const [key, label, type] = field;
      optional.append(type === "image" ? fileField(record, key, label, type)
        : type === "links" ? linkFields(record, key, label) : inputField(record, field));
    }
    panel.append(
      inputField(record, ["notionUrl", "Notion 页面链接", "url"]),
      element("label", { className: "checkbox" }, auto, "导入正文并公开到网站"),
      element("p", { className: "field-help", text: record.notionTitle
        ? `已导入《${record.notionTitle}》。`
        : "一次配置 Notion 只读连接后，已授权的页面会在发布后同步标题和正文。" }),
      element("details", { className: "composer-details" }, element("summary", { text: "其他信息（可选）" }), optional)
    );
    return panel;
  }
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

  const life = state.active === "life";
  const add = button(life ? "＋ 写一条日常" : "＋ 添加条目", () => {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format();
    data.push(state.active === "notes" ? { autoSync: githubMode }
      : ["life", "updates"].includes(state.active) ? { date: today } : {});
    markDirty();
    renderActive(data.length - 1);
    editor.querySelector(life ? "details[open] textarea" : "details[open] input")?.focus();
  }, "add-button");
  const entries = [...data.entries()];
  if (life) {
    editor.append(add);
    entries.reverse();
  }
  for (const [index, record] of entries) {
    const row = element("details", { className: "record" });
    row.open = expanded === index;
    const excerpt = life && record.summary?.trim().split(/\s+/).join(" ").slice(0, 70);
    const rowTitle = record.title || record.notionTitle || excerpt || record.role || record.text ||
      (life && record.photos?.length ? record.date : "新条目");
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
    row.append(element("div", { className: "row-actions" }, ...(life ? [] : [up, down]),
      button(life ? "删除日常" : "删除条目", () => {
        data.splice(index, 1);
        cleanupUploads();
        markDirty();
        renderActive();
      }, "danger")
    ));
    editor.append(row);
  }
  if (!life) editor.append(add);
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
  loginForm.elements.username.value = defaultAccount;
  $("password-login-help").hidden = false;
  $("login-method").hidden = false;
  $("bind-account").hidden = false;
}

function switchLoginMethod(useToken) {
  tokenLogin = useToken;
  $("local-credentials").hidden = useToken;
  $("github-credentials").hidden = !useToken;
  loginForm.elements.username.disabled = useToken;
  loginForm.elements.password.disabled = useToken;
  loginForm.elements.githubToken.disabled = !useToken;
  loginForm.elements.password.value = "";
  loginForm.elements.githubToken.value = "";
  $("login-method").textContent = useToken ? "返回用户名和密码登录" : "选择其他登录方式";
  showLogin();
}

$("login-method").addEventListener("click", () => switchLoginMethod(!tokenLogin));

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector("button");
  submit.disabled = true;
  $("login-method").disabled = true;
  message($("login-status"), "正在登录…");
  try {
    const fields = Object.fromEntries(new FormData(form));
    form.elements.password.value = "";
    form.elements.githubToken.value = "";
    await api("login", { json: fields });
    await loadSession();
  } catch (error) {
    showLogin(error.message);
  } finally {
    submit.disabled = false;
    $("login-method").disabled = false;
  }
});

const accountDialog = $("account-dialog");
const accountForm = $("account-form");
$("bind-account").addEventListener("click", () => {
  accountForm.elements.username.value = loginForm.elements.username.value || defaultAccount;
  message($("account-status"), "");
  accountDialog.showModal();
});
$("cancel-account").addEventListener("click", () => accountDialog.close());
accountDialog.addEventListener("close", () => accountForm.reset());
accountForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { username, password, confirmation } = Object.fromEntries(new FormData(accountForm));
  if (password !== confirmation) {
    message($("account-status"), "两次输入的密码不一致。", true);
    return;
  }
  const submit = accountForm.querySelector("[type=submit]");
  submit.disabled = true;
  message($("account-status"), "正在加密并保存…");
  try {
    try {
      await api("bind-account", { json: { username, password } });
    } catch (error) {
      if (error.status !== 409) throw error;
      if (!confirm("用当前令牌和密码更新这个浏览器里的同名账号？")) {
        message($("account-status"), "已取消更新。");
        return;
      }
      await api("bind-account", { json: { username, password, replace: true } });
    }
    loginForm.elements.username.value = username.trim();
    accountDialog.close();
    message($("publish-status"), "已绑定密码登录。下次可直接使用用户名和密码。");
  } catch (error) {
    message($("account-status"), error.message, true);
  } finally {
    submit.disabled = false;
  }
});

$("logout").addEventListener("click", async () => {
  if (state.busy || (state.dirty && !confirm("退出并放弃未发布的修改？"))) return;
  try {
    await api("logout", { json: {} });
    cleanupUploads(true);
    state.content = null;
    state.dirty = false;
    $("editor").replaceChildren();
    if (githubMode) switchLoginMethod(false);
    else showLogin();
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
  if (files.length > UPLOAD_FILE_LIMIT || files.reduce((sum, [, { file }]) => sum + file.size, 0) > UPLOAD_TOTAL_BYTES) {
    message($("publish-status"), `一次最多上传 ${UPLOAD_FILE_LIMIT} 个文件。请分批发布。`, true);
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
