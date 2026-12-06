# OpenAlex CCF Rank (`zotero-ccf`)

一个专为现代 Zotero（兼容 **Zotero 8–11**）打造的插件：通过 **OpenAlex** 自动检索文献的正式发表期刊或会议，并在 Zotero 文献列表中以彩色徽章展示 **CCF 2026（第七版）** 评级。

## 核心特性

- **内置 CCF 2026（第七版）完整目录**：收录全部 10 个学科领域共 **681 项**期刊与会议（295 本期刊 + 386 个会议），其中 246 本期刊预置严格校验的 ISSN / ISSN-L 索引。
- **OpenAlex 智能来源识别**：
  - 单条 DOI 查询走 OpenAlex Singleton 接口（2026 计费模型下成本为 `$0`）；多篇文献自动按 50 篇一批合并查询。
  - **arXiv 预印本转正追踪与 Comments 提取**：优先提取 OpenAlex 正式期刊/会议出版位置；若 OpenAlex 仍显示预印本或未收录，自动调用 arXiv 官方 API 解析网页 `Comments` / `Journal-ref` 中的录用声明（如 `Accepted at CoRL 2026.`、`NeurIPS 2024 Camera-ready Version`）。
  - 无 DOI 文献支持标题相似度 + 年份/首作者交叉兜底检索。
- **Google Scholar 一键直达搜索**：在文献右键菜单提供「在 Google Scholar 中搜索」，自动基于文献标题/DOI 在默认浏览器打开 Google Scholar 检索结果，方便核对最新录用信息与引用。
- **文献列表自定义列与排序**：
  - **`CCF 评级`** 列：以红 / 橙 / 蓝 / 灰胶囊徽章展示 `CCF-A` / `CCF-B` / `CCF-C` / `非CCF`（自适应亮色与暗黑模式），支持按 `A → B → C → 非CCF` 排序；鼠标悬停可查看 CCF 学科分类、发表来源全称、arXiv Comments 原文与匹配方式。
  - **`CCF 简称`** 列：展示匹配到的 CCF 2026 标准期刊/会议简称（如 `TPAMI`、`CVPR`、`NeurIPS`；无官方简称则显示 CCF 目录名）；对非 CCF 刊物同样自动展示简称（如 `CoRL`、`TMLR`、`RA-L`、`Nature`、`arXiv`、`CVPR Workshop` 等），支持排序与悬停查看完整详情。
  - **`发表来源`** 列（可选开启）：展示 OpenAlex 或 arXiv 备注识别到的期刊/会议名，若与本地文献字段不同则以 `✦ ` 标记提示。
- **不污染原库 + 一键安全写回**：
  - 查询结果默认保存在独立本地缓存（`<Zotero数据目录>/openalex-ccf/cache.json`），不改动 Zotero 原始字段。
  - 右键子菜单 **`OpenAlex CCF 评级`** 支持手动/强制重新查询、Google Scholar 搜索、清除缓存，以及**「将识别的期刊/会议写回文献字段」**（支持 `journalArticle`、`conferencePaper`，并在弹窗确认后将 `preprint` 安全转为正式条目类型）。
- **新增文献自动查询 & API Key 管理**：
  - 支持在设置面板配置免费 OpenAlex API Key（[openalex.org/settings/api](https://openalex.org/settings/api)）、一键测试连接与查看当日剩余额度，以及开关「新增文献自动查询」和「本地元数据回退匹配」。

## 安装方法

1. 前往 [Releases](https://github.com/Sycml/zotero-ccf/releases/latest) 下载最新的 `zotero-openalex-ccf-*.xpi` 文件。
2. 打开 Zotero → **工具 (Tools) → 插件 (Plugins)** → 点击右上角齿轮图标 → **Install Plugin From File...**。
3. 选择下载的 `.xpi` 文件完成安装，在文献列表表头右键勾选 **`CCF 评级`** 列即可使用。

## 本地开发与构建

需要 Node.js 22+ 与 `zip` 命令：

```bash
npm install
npm run typecheck     # TypeScript 严格类型检查
npm test              # 运行 Vitest 单元测试
npm run build         # 打包生成 dist/zotero-openalex-ccf-<version>.xpi
npm run build:ccf     # 重新拉取并构建 CCF 2026 目录与 ISSN 索引
npm run smoke         # 运行 OpenAlex 实时 API 冒烟测试
```

## 数据来源与致谢

- **CCF 2026（第七版）目录**：整合自中国计算机学会官方目录及开源社区整理项目（`atom-im/ccf`、`WenyanLiu/CCFrank4dblp`），并通过 CrossRef Journals API 严格核验补充 ISSN。
- **文献与来源元数据**：由 [OpenAlex](https://openalex.org/)（CC0 开放学术知识图谱）提供。
