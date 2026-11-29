import { randomBytes } from "node:crypto";

export function siteConfig(values) {
  return {
    ADMIN_USERNAME: "Harry",
    ADMIN_PASSWORD: values.ADMIN_PASSWORD,
    ADMIN_PASSWORD_HASH: values.ADMIN_PASSWORD_HASH,
    SESSION_SECRET: values.SESSION_SECRET || randomBytes(48).toString("base64url"),
    GITHUB_REPOSITORY: "Curry-ZHR/Curry-ZHR.github.io",
    GITHUB_BRANCH: "master",
    SITE_URL: "https://curry-zhr.github.io",
    GITHUB_TOKEN: values.SITE_PUBLISH_TOKEN || (values.CODESPACES === "true" ? values.GITHUB_TOKEN : undefined),
    NOTION_TOKEN: values.NOTION_TOKEN
  };
}
