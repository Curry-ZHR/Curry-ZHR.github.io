# Harry 网站后台

访客访问 [Harry 的公开网站](https://curry-zhr.github.io/)。发布把内容与本次上传文件放在同一个提交中，GitHub Pages 随后构建。所有发布内容和文件都进入公开仓库和提交历史。

## 在线管理网站

1. 在 GitHub 创建 [fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Harry%20Site%20Admin&target_name=Curry-ZHR&contents=write)。仓库范围选 **Only select repositories**，只添加 `Curry-ZHR/Curry-ZHR.github.io`。仓库 **Contents** 权限选 **Read and write**。
2. 在 [在线后台](https://curry-zhr.github.io/admin/) 点 **选择其他登录方式**，输入令牌登录。点右上角 **设置密码登录**，填写用户名和密码。此浏览器会保留加密后的令牌，以后可用密码登录。其他浏览器和新的本地用户名需要分别绑定令牌。
3. 选左边的模块，修改或添加条目，选择图片，然后点击 **发布到网站**。一次支持 9 个文件，单个 6 MB。生活日常可单发文字、单发照片或同时发布，每条可添加最多 9 张照片。动态用于职业变动、工作项目和论文进展。简历可上传 PDF。

在线编辑器与公开站同在 GitHub Pages。编辑器通过 GitHub API 把内容和文件写入网站仓库，GitHub Pages 构建完成后，公开站就会显示更新。日常编辑不占用 Codespaces 额度。

## 可选的 GitHub Codespaces

1. 从 [GitHub Codespaces](https://github.com/codespaces) 创建或启动该仓库的 Codespace。在 **Ports** 面板确认 8787 的可见性为 **Private**，打开「Harry 网站后台」。私有端口需要你的 GitHub 账户，后台用户名是 `Harry`。
2. 仓库的 Codespaces Secret `ADMIN_PASSWORD_HASH` 可保存初始口令的核验值。如需设自己的后台口令，在 GitHub 账户的 [Codespaces Secrets](https://github.com/settings/codespaces) 新建 `ADMIN_PASSWORD`，设一条至少 12 个字符的口令，仅授权 `Curry-ZHR/Curry-ZHR.github.io`。这个口令会优先使用。
3. 如果 Codespaces 自带的 GitHub 凭据无法发布，在 GitHub 创建仅授权此仓库、权限为 **Contents: Read and write** 的 [fine-grained token](https://github.com/settings/personal-access-tokens/new)。把它保存为 Codespaces Secret `SITE_PUBLISH_TOKEN`，重启 Codespace 后重试发布。
4. 选左边的模块，修改或添加条目，选择图片，然后点击 **发布到网站**。一次支持 9 个文件，单个 6 MB。简历可上传 PDF。未发布修改保存在当前编辑窗口中。

后台随 Codespace 启停。可以在 [GitHub Codespaces](https://github.com/codespaces) 恢复上次的环境。公开网站由 GitHub Pages 持续提供访问。若加设或变更了 Secret，停止再启动 Codespace，让 GitHub 注入最新设置。

## Notion 笔记

- 在 GitHub Pages 后台新增笔记，粘贴 Notion 链接，勾选 **导入正文并公开到网站** 后发布。只要页面已共享给集成，且仓库 Actions 已设置下文的两个 Secret，工作流就会导入正文并触发网站构建。
- 只需要入口链接时，在 **笔记** 新增条目，填写你已允许访客阅读的 Notion 页面链接。
- 在 [Notion 集成设置](https://www.notion.so/profile/integrations) 创建拥有 Read content 权限的内部集成。在愿意公开的页面中，通过 **Connections** 将页面共享给该集成。
- 本地或 Codespaces 后台还支持按标题搜索已共享的页面和预览正文。在本机运行下方的后台设置命令并输入 Notion 令牌，或将令牌保存为仅授权本站仓库的 Codespaces Secret `NOTION_TOKEN`。预览后点击 **应用到当前笔记**，确认内容再发布。常用文字、标题、列表、引用、代码、链接和外链图片可导入。Notion 临时托管图片可通过后台重新上传，预览会列出跳过的块。
- 手动更新时，在笔记里点 **检查 Notion 更新**。需要每日同步时，对选中的笔记勾选允许选项，并在本仓库的 **Settings → Secrets and variables → Actions** 设置 `NOTION_TOKEN` 和 `SITE_PUBLISH_TOKEN` 两个仓库 Secret。`Sync selected Notion notes` 工作流也可在 Actions 里手动运行。

## 在自己的 Mac 上运行

需要 Node.js 22 或更新版本。在仓库目录运行：

```sh
npm --prefix .site-admin ci
npm --prefix .site-admin run setup
npm --prefix .site-admin start
```

然后打开 [本地后台](http://127.0.0.1:8787/)。设置命令使用不回显的终端输入，在本地忽略文件里保存带盐的口令核验值。填写发布令牌才能写入线上，Notion 令牌可以稍后再配。修改设置后重启后台。
