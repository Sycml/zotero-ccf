# OpenAlex CCF Rank (`zotero-ccf`)

**简体中文** | [English](./README_EN.md)

一个专为现代 Zotero（兼容 **Zotero 8 – 11**）打造的插件：通过 **OpenAlex** 与 **arXiv** 自动检索文献的正式发表期刊或会议，并在 Zotero 文献列表中以彩色徽章展示 **CCF 2026（第七版）** 评级与简称。

---

## 核心特性

### 1. 内置 CCF 2026（第七版）完整目录
- 收录中国计算机学会（CCF）2026 年第七版推荐国际学术会议和期刊目录，覆盖全部 **10 个学科领域**、共 **681 项**刊物（**295 本期刊 + 386 个会议**）。
- 内置 **246 本期刊**经 CrossRef 校验的 ISSN / ISSN-L 索引，以及 **62 条**高频 OpenAlex 刊物别名与更名映射。

### 2. OpenAlex 智能检索与「精准 → 模糊」自动降级
- **DOI 优先与批量合并**：单条 DOI 走 OpenAlex Singleton 接口（2026 计费模型下成本为 `$0`）；批量查询自动按 50 篇一批合并请求，降低额度消耗。
- **标题精准检索 + 模糊兜底**：无 DOI 文献先通过 `filter=title.search` 做严格标题匹配（相似度 `>= 0.88`）；若未命中，先复用已返回的候选结果进行模糊评分（零额外请求），仍未命中则自动降级调用 OpenAlex `/works?search=` 全文相关性检索，并结合**首作者姓氏整词校验**、**年份窗口**、**主标题提取**与 **Levenshtein 编辑距离**防止误判。
- **arXiv 预印本转正追踪与 Comments 提取**：
  - 优先采用 OpenAlex 中的正式发表位置；若 DOI 仅命中预印本，自动按标题（精准 → 模糊）检索非预印本正式发表版本。
  - 若 OpenAlex 仍显示预印本或未收录，自动调用 arXiv 官方 API 解析 `Comments` / `Journal-ref` 中的录用声明（如 `Accepted at CoRL 2026.`、`NeurIPS 2024 Camera-ready Version`）。

### 3. 五层 CCF 目录匹配引擎（L1 – L5）
查询到发表来源后，依次按由严到宽的五层策略匹配 CCF 2026 目录：
1. **L1 · ISSN 精确匹配**（最高置信度）
2. **L2 · 规范化全称精确匹配**（自动清理 `Proceedings of...`、年份、届次等前后缀）
3. **L3 · 别名映射与去主办方全称匹配**（兼容 OpenAlex 常见异名及 2026 更名刊物）
4. **L4 · 括号 / 年份后缀 / 显式简称匹配**（内置短简称防误判保护，并屏蔽 Workshop）
5. **L5 · 名称模糊匹配兜底**：在 L1–L4 全部未命中时触发，基于 **IDF 加权软词项对齐** + **规范化 Levenshtein 相似度**，支持常见学术缩写展开（如 `Trans.`、`Int.`、`Conf.`）、轻微拼写误差及复合词拆分（如 `Multi-Agent` ↔ `Multiagent`），并内置**主题词覆盖规则**、**地区/形态限定词互斥守卫**（避免 `AsiaCCS`/`EuroS&P`/`Letters`/`Findings`/`Workshop` 误判）与**歧义边距守卫**。
- 所有通过模糊检索或模糊匹配命中的条目均会在悬停提示（Tooltip）中明确标注匹配方式与相似度百分比。

### 4. 自定义文献列表列与排序
在 Zotero 文献列表表头右键即可按需勾选显示以下 3 列（均自适应亮色与暗黑模式）：

| 列名 | 展示内容 | 说明 |
| --- | --- | --- |
| **`CCF 评级`** | `A` / `B` / `C`（可选显示 `非CCF`） | 支持彩色胶囊徽章或极简纯文字 `A` / `B` / `C` 两种样式；默认不显示 `非CCF` 标签（可在设置中开启），支持按 `A → B → C` 自然排序；悬停可查看 CCF 学科领域、目录全称、匹配方式、相似度及 arXiv Comments 原文 |
| **`CCF 简称`** | `TPAMI`、`CVPR`、`NeurIPS`、`CoRL`、`RA-L` 等 | 命中 CCF 显示官方标准简称（无简称则显示目录全称）；非 CCF 刊物同样自动提取/推导简洁简称（支持常见顶会/期刊、`arXiv`、`Workshop` 及 ISO-4 缩写） |
| **`发表来源`** | OpenAlex / arXiv 识别到的期刊或会议全称 | 当识别结果与 Zotero 当前本地字段不一致时以 `✦ ` 前缀高亮提示，方便核对并一键写回 |

### 5. 导入自动查询、一键批量查询、Google Scholar 直达与安全写回
- **不污染原库**：所有查询结果默认保存在独立本地缓存 `<Zotero 数据目录>/openalex-ccf/cache.json`，不自动修改 Zotero 原有文献字段。
- **新增导入自动触发查询**：通过浏览器插件、DOI/arXiv 标识符、BibTeX/RIS 导入或拖入 PDF 识别元数据新增文献时，自动防抖合并并排队静默查询 CCF 评级，支持元数据延迟补全后自动补查。
- **多入口一键查询**（自动跳过已缓存文献，单次待查询超过 100 篇时弹窗确认防误触）：
  - **顶部工具栏一键按钮**：点击主工具栏 CCF 图标，直接查询当前分类（或当前文库）中的所有未缓存文献。
  - **分类 / 文库右键菜单**：在左侧任意分类或「我的文库」上右键 → **`OpenAlex CCF 评级`**，支持一键获取未查询文献或强制重新查询全部文献。
  - **顶部「工具 (Tools)」菜单**：点击 **`OpenAlex CCF：一键查询当前文库未查文献`** 即可一键补查全库。
  - **设置面板按钮**：在 **设置 → OpenAlex CCF 评级** 中点击 **「一键查询全部未查文献」**，查完自动刷新缓存统计。
- 在任意文献上右键打开 **`OpenAlex CCF 评级`** 子菜单，可执行：
  - **获取 CCF 评级（OpenAlex / arXiv）**：查询尚未缓存或未命中的文献。
  - **强制重新查询 OpenAlex / arXiv**：忽略已有缓存，重新拉取最新数据。
  - **在 Google Scholar 中搜索**：基于标题或 DOI 在默认浏览器一键打开 Google Scholar 检索页（批量超过 5 篇时弹窗确认）。
  - **将识别的期刊/会议写回文献字段**：支持写回 `journalArticle` 与 `conferencePaper`；对已识别到正式发表来源的 `preprint` 预印本，弹窗确认后安全转为正式论文类型并保留原有标题、作者、笔记与附件。
  - **清除所选文献 CCF 缓存**：清除当前选中条目的本地缓存记录。

### 6. 设置面板与配额管理
在 Zotero **设置 → OpenAlex CCF 评级** 中可配置：
- **OpenAlex API Key**：支持填写免费 API Key（[openalex.org/settings/api](https://openalex.org/settings/api)，每日 `$1` 额度、30 req/s）或留空使用免 Key 模式，提供**一键测试连接 / 查看当日剩余额度**。
- **自动化与匹配开关**：
  - 新增文献时自动通过 OpenAlex 查询 CCF 评级（默认开启）
  - 对 arXiv 文献自动提取 `Comments` / `Journal-ref` 录用信息（默认开启）
  - OpenAlex 未命中时尝试使用文献本地期刊字段匹配 CCF（默认开启）
- **列显示样式（即时生效）**：
  - 使用彩色胶囊样式显示 CCF 评级（默认开启；取消勾选后仅以纯文字 `A` / `B` / `C` 展示）
  - 对非 CCF 刊物显示“非CCF”标签（默认不显示）
- **目录与缓存统计**：实时查看内置 CCF 2026 目录条目数、各等级缓存统计，支持**一键查询全部未查文献**及一键清空全部缓存。

---

## 安装方法

1. 前往 [Releases](https://github.com/Sycml/zotero-ccf/releases/latest) 下载最新的 `zotero-openalex-ccf-*.xpi` 文件。
2. 打开 Zotero（8 – 11）→ **工具 (Tools) → 插件 (Plugins)** → 点击右上角齿轮图标 → **Install Plugin From File...**。
3. 选择下载的 `.xpi` 文件完成安装。
4. 在主文献列表表头右键，勾选 **`CCF 评级`**、**`CCF 简称`**（以及可选的 **`发表来源`**）列即可使用。

---

## 本地开发与构建

环境要求：**Node.js 22+** 与 `zip` 命令。

```bash
npm install           # 安装开发依赖
npm run typecheck     # TypeScript 严格类型检查
npm test              # 运行 Vitest 单元测试
npm run build         # 打包生成 dist/zotero-openalex-ccf-<version>.xpi
npm run build:ccf     # 重新拉取并构建 CCF 2026 目录与 ISSN 索引
npm run smoke         # 运行 OpenAlex 实时 API 冒烟测试
```

---

## 数据来源与致谢

- **CCF 2026（第七版）目录**：整合自中国计算机学会官方目录及开源社区整理项目（`atom-im/ccf`、`WenyanLiu/CCFrank4dblp`），并通过 CrossRef Journals API 核验补充 ISSN。
- **文献与发表来源元数据**：由 [OpenAlex](https://openalex.org/)（CC0 开放学术知识图谱）与 [arXiv API](https://info.arxiv.org/help/api/index.html) 提供。
