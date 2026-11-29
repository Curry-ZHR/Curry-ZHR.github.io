import { load as yaml, JSON_SCHEMA } from "js-yaml";
import { githubRepository } from "../../admin/repository.mjs";

const DATA = "_data/homepage";

function dateText(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? "");
}

function emphasis(value) {
  return String(value ?? "").replace(/<span class=['"]hl-red['"]>([^<]+)<\/span>/g, "**$1**");
}

function experienceFromLegacy(item) {
  if (typeof item !== "string") return item;
  const row = item.match(/^(.*?) at <span class=['"]hl-red['"]>([^<]+)<\/span>\.\s*\(([^)]+)\)$/);
  return row ? { role: row[1], organization: row[2], period: row[3] } : { text: emphasis(item) };
}

export function repository(env, fetcher = fetch) {
  const repo = githubRepository(env, fetcher);

  async function legacy(revision) {
    const names = ["about", "internships", "educations", "awards", "publications", "news", "projects"];
    const [config, ...content] = await Promise.all([
      repo.file("_config.yml", revision),
      ...names.map((name) => repo.file(`${DATA}/${name}.yml`, revision, name === "projects"))
    ]);
    const configData = yaml(config, { schema: JSON_SCHEMA });
    const [about, experience, education, awards, publications, news, projects] = content.map((source) =>
      source === null ? [] : yaml(source, { schema: JSON_SCHEMA }) ?? []);
    return {
      version: 1,
      profile: {
        name: configData.name, chineseName: "张华锐", headline: "Robotics & Embodied AI",
        bio: about.join("\n\n"), resume: "/files/harry-zhang-resume.pdf"
      },
      contact: {
        email: configData.author.email,
        github: configData.author.github ? `https://github.com/${configData.author.github}` : "",
        scholar: configData.author.googlescholar
      },
      experience: experience.map(experienceFromLegacy).reverse(),
      education: education.map((item) => typeof item === "string" ? { text: item } : item).reverse(),
      awards: awards.map((item) => ({ text: item })),
      publications,
      updates: news.map((item) => ({
        title: item.title || item.text, summary: item.title ? item.text : "", date: dateText(item.date),
        links: item.links, image: item.image, imageAlt: item.imageAlt
      })),
      projects,
      life: [],
      notes: []
    };
  }

  return { read: () => repo.read(legacy), publish: repo.publish };
}
