import { AdminError, normalizeSite } from "./schema.mjs";
import { UPLOAD_FILE_LIMIT, UPLOAD_FILE_MB, UPLOAD_FILE_BYTES, UPLOAD_TOTAL_BYTES } from "./limits.mjs";

const MAX_REQUEST = UPLOAD_TOTAL_BYTES + 2 * 1024 * 1024;
const MARKER = /^upload:[0-9a-f-]{36}$/;

async function boundedForm(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_REQUEST) throw new AdminError(413, "本次上传总量超过限制。");
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("multipart/form-data;")) {
    throw new AdminError(415, "请通过后台提交发布内容。");
  }
  let size = 0;
  const body = request.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > MAX_REQUEST) throw new AdminError(413, "本次上传总量超过限制。");
      controller.enqueue(chunk);
    }
  }));
  return new Response(body, { headers: { "Content-Type": request.headers.get("Content-Type") } }).formData();
}

function format(bytes) {
  const ascii = (start, count) => String.fromCharCode(...bytes.subarray(start, start + count));
  if (ascii(0, 5) === "%PDF-") return "pdf";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "webp";
  if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) return "gif";
  if (ascii(4, 4) === "ftyp" && ["avif", "avis"].includes(ascii(8, 4))) return "avif";
  return "";
}

export async function publication(request) {
  return preparePublication(await boundedForm(request));
}

export async function preparePublication(form) {
  const payload = form.get("site");
  const revision = form.get("revision");
  if (typeof payload !== "string" || payload.length > 850_000 ||
      typeof revision !== "string" || !/^[0-9a-f]{40}$/.test(revision)) {
    throw new AdminError(400, "缺少有效的发布内容或分支版本。");
  }
  const files = Array.from(form.entries()).filter(([key]) => key !== "site" && key !== "revision");
  if (files.length > UPLOAD_FILE_LIMIT) throw new AdminError(413, `每次最多上传 ${UPLOAD_FILE_LIMIT} 个文件。`);
  const uploads = new Map();
  const attachments = new Map();
  let total = 0;
  for (const [key, file] of files) {
    if (!MARKER.test(key) || uploads.has(key) || typeof file === "string") {
      throw new AdminError(400, "提交的文件与上传字段不匹配。");
    }
    total += file.size;
    if (file.size > UPLOAD_FILE_BYTES || total > UPLOAD_TOTAL_BYTES) {
      throw new AdminError(413, `单个文件最多 ${UPLOAD_FILE_MB} MB。`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extension = format(bytes);
    if (!extension) throw new AdminError(415, "只支持 JPEG、PNG、WebP、GIF、AVIF 图片和 PDF。");
    const kind = extension === "pdf" ? "pdf" : "image";
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const id = Array.from(hash.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const path = `${kind === "pdf" ? "files" : "images"}/uploads/${id}.${extension}`;
    uploads.set(key, { path: `/${path}`, kind });
    attachments.set(path, { path, bytes });
  }

  const used = new Set();
  const content = normalizeSite(JSON.parse(payload), {
    get(key) {
      const file = uploads.get(key);
      if (file) used.add(file.path.slice(1));
      return file;
    }
  });
  return { revision, content, attachments: Array.from(used, (path) => attachments.get(path)) };
}
