import { LIFE_PHOTO_LIMIT } from "./limits.mjs";

export class AdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const invalid = (name) => { throw new AdminError(400, `${name} 格式有误。`); };
const object = (value, name) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid(name);
  return value;
};
const text = (value, name, max = 255, required = false) => {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") invalid(name);
  const clean = value.trim();
  if (clean.length > max || (required && !clean)) invalid(name);
  return clean;
};
const list = (value, name, max, parse) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) invalid(name);
  return value.map((entry, index) => parse(entry, `${name} #${index + 1}`));
};

export function https(value, name, required = false) {
  const clean = text(value, name, 2048, required);
  if (!clean) return "";
  let url;
  try { url = new URL(clean); } catch { invalid(name); }
  if (url.protocol !== "https:" || url.username || url.password) invalid(name);
  return url.href;
}

export function notionPageId(value) {
  const input = text(value, "Notion 页面", 2048, true);
  const idPattern = /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|[a-f0-9]{32}/i;
  if (new RegExp(`^(?:${idPattern.source})$`, "i").test(input)) {
    return input.replaceAll("-", "").toLowerCase();
  }
  const url = new URL(https(input, "Notion 页面"));
  if (url.hostname !== "notion.so" && !url.hostname.endsWith(".notion.so") &&
      !url.hostname.endsWith(".notion.site") && url.hostname !== "notion.site") {
    invalid("Notion 页面");
  }
  const match = url.pathname.match(new RegExp(`(${idPattern.source})/?$`, "i"));
  if (!match) invalid("Notion 页面");
  return match[1].replaceAll("-", "").toLowerCase();
}

function media(value, name, replacements, kind = "image") {
  const clean = text(value, name, 2048);
  if (!clean) return "";
  if (clean.startsWith("upload:")) {
    const replacement = replacements.get(clean);
    if (!replacement || replacement.kind !== kind) invalid(name);
    return replacement.path;
  }
  const shape = kind === "image"
    ? /^\/images\/(?:[a-z\d_-]+\/)*[a-z\d_.-]+\.(?:avif|gif|jpe?g|png|webp)$/i
    : /^\/files\/(?:[a-z\d_-]+\/)*[a-z\d_.-]+\.pdf$/i;
  return shape.test(clean) ? clean : https(clean, name);
}

const imageFields = (item, field, replacements) => ({
  image: media(item.image, `${field} · 图片`, replacements),
  imageAlt: text(item.imageAlt, `${field} · 图片描述`, 240)
});

function date(value, name, required = false) {
  const clean = text(value, name, 10, required);
  if (!clean) return "";
  if (!/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/.test(clean)) invalid(name);
  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(clean)) invalid(name);
  return clean;
}

function links(value, name) {
  return list(value, name, 12, (entry, field) => {
    const item = object(entry, field);
    return { label: text(item.label, field, 60, true), url: https(item.url, field, true) };
  });
}

export const NOTE_BLOCKS = [
  "paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item",
  "numbered_list_item", "to_do", "quote", "callout", "code", "divider",
  "image", "link"
];

export function noteBlocks(value) {
  return list(value, "Notion 内容", 250, (entry, field) => {
    const item = object(entry, field);
    if (!NOTE_BLOCKS.includes(item.type)) invalid(field);
    if (!Number.isInteger(item.depth) || item.depth < 0 || item.depth > 4) invalid(field);
    return {
      type: item.type,
      depth: item.depth,
      checked: item.checked === true,
      url: https(item.url, field),
      alt: text(item.alt, field, 240),
      runs: list(item.runs, field, 120, (value, name) => {
        const run = object(value, name);
        if (typeof run.text !== "string" || run.text.length > 5000) invalid(name);
        return {
          text: run.text,
          url: https(run.url, name),
          bold: run.bold === true,
          italic: run.italic === true,
          code: run.code === true
        };
      })
    };
  });
}

export function normalizeSite(value, replacements = new Map()) {
  const site = object(value, "网站数据");
  if (site.version !== 1 && site.version !== 2) invalid("网站数据版本");
  const profile = object(site.profile, "个人简介");
  const contact = object(site.contact, "联系方式");
  const email = text(contact.email, "邮箱", 254);
  if (email && !/^[a-z\d.!#$%&'*+/=^_`{|}~-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(email)) invalid("邮箱");
  const rows = (name, field, parse) => list(site[name], field, 150, (value, label) =>
    parse(object(value, label), label));

  const card = (item, field) => ({
    title: text(item.title, `${field} · 标题`, 300, true),
    summary: text(item.summary, `${field} · 内容`, 12000),
    links: links(item.links, `${field} · 链接`),
    ...imageFields(item, field, replacements)
  });

  return {
    version: 2,
    profile: {
      name: text(profile.name, "英文姓名", 80, true),
      chineseName: text(profile.chineseName, "中文姓名", 80),
      headline: text(profile.headline, "主页副标题", 130, true),
      bio: text(profile.bio, "简介", 15000),
      heroDesktop: media(profile.heroDesktop, "桌面封面", replacements) || "/images/harry-evening-lab.webp",
      heroMobile: media(profile.heroMobile, "手机封面", replacements) || "/images/harry-evening-lab-mobile.webp",
      resume: media(profile.resume, "简历 PDF", replacements, "pdf")
    },
    contact: { email, github: https(contact.github, "GitHub"), scholar: https(contact.scholar, "Google Scholar"),
      links: links(contact.links, "其他联系方式") },
    experience: rows("experience", "经历", (item, field) => {
      const role = text(item.role, `${field} · 职位`);
      const organization = text(item.organization, `${field} · 机构`);
      const legacy = text(item.text, field, 1000);
      if (!(role && organization) && !legacy) invalid(field);
      return { role, organization, text: legacy, period: text(item.period, field, 100),
        highlights: list(item.highlights, field, 30, (value, label) => text(value, label, 1500, true)),
        ...imageFields(item, field, replacements) };
    }),
    education: rows("education", "教育", (item, field) => ({
      text: text(item.text, field, 1000, true), tag: text(item.tag, field, 80),
      ...imageFields(item, field, replacements)
    })),
    awards: rows("awards", "奖项", (item, field) => ({
      text: text(item.text, field, 1000, true), ...imageFields(item, field, replacements)
    })),
    publications: rows("publications", "论文", (item, field) => ({
      ...card(item, field), status: text(item.status, field, 100),
      authors: text(item.authors, field, 2000), venue: text(item.venue, field, 300)
    })),
    projects: rows("projects", "项目", (item, field) => ({
      ...card(item, field), status: text(item.status, field, 100)
    })),
    updates: rows("updates", "动态", (item, field) => ({
      ...card(item, field), date: date(item.date, field, true), category: text(item.category, field, 80)
    })),
    life: rows("life", "生活日常", (item, field) => {
      const rawPhotos = item.photos ?? (item.image ? [{ image: item.image, imageAlt: item.imageAlt }] : []);
      const photos = list(rawPhotos, `${field} · 最多 ${LIFE_PHOTO_LIMIT} 张照片`, LIFE_PHOTO_LIMIT, (photo, label) => {
        const result = imageFields(object(photo, label), label, replacements);
        if (!result.image) invalid(label);
        return result;
      });
      const title = text(item.title, `${field} · 标题`, 300);
      const summary = text(item.summary, `${field} · 正文`, 12000);
      if (!title && !summary && !photos.length) throw new AdminError(400, `${field} · 请填写正文或添加照片。`);
      return {
        title, summary, photos, date: date(item.date, field, true),
        category: text(item.category, field, 80), links: links(item.links, `${field} · 链接`)
      };
    }),
    notes: rows("notes", "笔记", (item, field) => {
      const previousId = text(item.notionId, field, 32);
      if (previousId && !/^[a-f0-9]{32}$/.test(previousId)) invalid(field);
      const notionUrl = https(item.notionUrl, `${field} · Notion 页面链接`);
      const id = item.autoSync === true && notionUrl ? notionPageId(notionUrl) : previousId;
      const title = text(item.title, `${field} · 标题`, 300);
      if (!title && !notionUrl && !id) throw new AdminError(400, `${field} · 请添加 Notion 链接或填写标题。`);
      const sameSource = id && id === previousId;
      return {
        title, summary: text(item.summary, `${field} · 简介`, 12000),
        links: links(item.links, `${field} · 链接`), ...imageFields(item, field, replacements),
        date: date(item.date, field),
        notionUrl,
        notionId: id,
        notionTitle: sameSource ? text(item.notionTitle, field, 300) : "",
        autoSync: Boolean(id && item.autoSync === true),
        blocks: sameSource ? noteBlocks(item.blocks) : []
      };
    })
  };
}
