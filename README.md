# UESTC 教师评价库

> 电子科技大学课程评价检索站 —— 输入老师姓名 / 全拼 / 首字母，查看该老师的往届课程评价、授课信息与教师主页履历。

**在线访问**：<https://alloverzyt.github.io/UESTC_teacher_DB/>

[观看 44 秒功能演示：选课，选谁？（1440p）](https://alloverzyt.github.io/UESTC_teacher_DB/media/uestc-teacher-db.mp4?v=4)

界面形态参考 [OIerDb](https://github.com/OIerDb-ng/OIerDb)：**数据与前端分离**，构建期用脚本把知识库表格与教师主页抓取结果产出静态数据，前端纯本地检索 —— 无后端、无构建、无依赖、无追踪。本项目仅借鉴其检索交互与视觉思路，**未使用其任何代码**。

## 特性

- **一个输入框搞定**：姓名 / 全拼（`xiejianzhi`）/ 首字母（`xjz`）都能命中，按匹配度排序。
- **评价摘录 + 自动标签**：关键词归纳标签，正负极性分开；每条评价标注出处，重复收录的保留多个来源。
- **手机端**：分类、标签和负面标签开关收进「筛选」，顶部提示显示 2 秒后自动收起。
- **官方履历**：抓取学校教师主页，保留职称、导师类型、学位、所属院系、研究方向、简介、获奖等公开信息。
- **教师照片**：主页有头像的会显示（`referrerpolicy="no-referrer"` + 懒加载 + 加载失败自动隐藏）。
- **零构建零依赖**：原生 HTML / CSS / JS，无打包器、无框架；除老师页的可选评论框（giscus）外，所有资源都托管在本仓库，双击 `index.html` 即可离线使用。
- **深浅色自适应**：`prefers-color-scheme` 跟随系统。
- **隐私优先**：构建期剔除邮箱、电话、地址等联系方式字段，正文自由文本中的手机号整句丢弃。
- **可留言补充**：老师页底部接入 giscus，GitHub 登录即可评论，讨论串按老师姓名自动归位（见下文）。

## 技术选型

| 项 | 选择 |
| --- | --- |
| 前端 | 原生 HTML + CSS + JS（IIFE，无依赖），hash 路由 |
| 数据 | 构建期产出 `data/*.js`，运行时内嵌为 `window.UESTC_DB` / `window.UESTC_FACULTY` |
| 构建 | 仅 Python 脚本（离线跑一次），**不需要 Node / npm** |
| 托管 | GitHub Pages（GitHub Actions 自动发布） |

## 目录结构

```
UESTC_teacher_DB/
├─ index.html                入口页（含 SEO / 社交分享元信息）
├─ assets/
│  ├─ app.js                 全部前端逻辑（原生 JS，IIFE，无依赖）
│  ├─ style.css              主题样式（含深色模式）
│  ├─ logo.png               站点 logo / apple-touch-icon
│  └─ favicon-32.png / favicon-64.png
├─ data/
│  ├─ teachers.js            生成产物：评价库 → window.UESTC_DB
│  ├─ faculty.js             生成产物：教师主页 → window.UESTC_FACULTY
│  └─ build_report.txt       评价库清洗报告
├─ tools/
│  ├─ build_data.py          评价库生成器（读 xlsx）
│  └─ fetch_faculty.py       教师主页抓取 + 履历生成器（含隐私清洗）
├─ .github/
│  ├─ workflows/deploy.yml    GitHub Pages 自动发布
│  ├─ ISSUE_TEMPLATE/         错误报告 / 数据更正模板
│  └─ dependabot.yml          跟踪 Actions 版本更新
├─ robots.txt / sitemap.xml   搜索引擎抓取配置
├─ .nojekyll                  GitHub Pages 分支发布时需要
└─ LICENSE                    MIT
```

## 本地预览

```powershell
cd UESTC_teacher_DB
python -m http.server 8123 --bind 127.0.0.1
```

打开 <http://127.0.0.1:8123/>。直接双击 `index.html`（`file://`）也能用 —— 数据是以 `<script>` 形式内嵌的，起本地服务器只是更接近线上环境。

## 页面路由

| 路由 | 说明 |
| --- | --- |
| `#/` | 检索首页：搜索框 + 「只看有评价 / 全部老师」+ 分类下拉 + 标签 chips |
| `#/t/<姓名>` | 老师详情：统计、老师级标签、官方履历、照片、按「分类 / 课程」分组的评价原文 |
| `#/about` | 关于：数据概览、免责声明、更新说明 |

### 批量查询

首页直接粘贴多位教师姓名（空格、顿号、逗号或换行分隔），自动按共同课程分组。也可每行指定课程，例如：

```text
微积分：高建、李红、高中喜
体育：马强、梁媛
```

默认按推荐等级排序，同级按本课评价数排列。每条评价有负面标签记 −1，否则有正面标签记 +1，其余记 0；总和 ≥2 为优先推荐，1 为推荐，其余为参考有限，无评价排最后。标签是关键词匹配结果，不是教学质量评分。体育汇总各项目，指定学期不混入其他学期。右上角 Star 直达 GitHub 仓库。

## 数据管线

数据来源分两条线，均**离线**执行，产物直接入库（`data/*.js` 提交进仓库，站点无需运行期构建）。

### 1. 评价库（`data/teachers.js`）

```powershell
python -m pip install openpyxl pypinyin
python tools/build_data.py
```

读知识库里的 `选课指南_课程评价.xlsx`，逐页签定位表头，再合并下列人工整理的指南摘录，每行依次为 `[教师姓名, 课程, 分类, 评价]`。只收录能对应到教师和课程的内容，不将笼统选课建议挂到个人名下。

- `tools/guide2024.json`：2024 选课指南（来自学长学姐们的老师评价）
- `tools/guide2021.json`：选课指南 2021（经资料提供者授权收录评价摘录，未上传原始 PDF）
- `tools/fresh.json`：大一下选课指南
- `tools/advice.json`：选课建议 i

构建结果见 `data/teachers.js` 和 `data/build_report.txt`，各来源条数可能因共同收录而重叠。

- 老师名拆分（`张三;李四` / `张三、李四` / `张三(教练)` 等写法统一）、同名合并、按 `(老师, 课程, 原文归一化)` 去重
- 构建期用 `pypinyin` 生成全拼与首字母索引，运行时零依赖

换机器可用 `--xlsx 路径` 指定表格。默认构建合并表格与四份指南摘录。

### 2. 教师主页履历（`data/faculty.js`）

```powershell
python tools/fetch_faculty.py all      # 抓名册 / 学院表 / 逐位老师主页（联网，带缓存）
python tools/fetch_faculty.py build    # 有缓存时只重新生成 data/faculty.js（离线）
```

子命令：`roster` / `colleges` / `profiles` / `relists` / `build` / `all`，支持 `--limit`、`--force`。
网络缓存（名册、学院表、姓名匹配表、每位老师的原始主页 JSON）写在 `tools/_cache/`，**已在 `.gitignore` 中排除**；重新生成前先跑一次 `all` 把缓存抓回来即可。

当前产物覆盖：**1000 位老师**有主页信息，其中 **935 位**含所属院系、**518 位**含照片。

#### 隐私清洗

教师主页抓取结果在构建期做以下处理（见 `tools/fetch_faculty.py` 的 `_strip_priv`）：

- 邮箱、电话、传真、地址等**联系方式字段整体剔除**；
- 官网反爬用的 40+ 位十六进制混淆串清除；
- 正文自由文本里出现的**手机号整句丢弃**（号码常独占一句「联系方式：1xx…」，只删号码会留下残句）；
- 清洗后复核：文字字段中手机号 / 邮箱命中数均为 0。

### 检索排序

精确名(100) → 首字母(95) → 全拼(90) → 姓名前缀(80) → 首字母前缀(70) → 全拼前缀(65) → 姓名包含(50) → 拼音包含(40)；同分按「评价条数 → 首字母」排序。

### 自动标签

15 类标签，按极性分为正面 / 中性 / 负面，关键词匹配时带**否定前缀保护**（向前看两个非空白字符，遇到「不 / 没 / 别 / 无 / 未 / 非 / 莫」则视为否定，不计入）。标签由程序归纳，**仅供参考**，请以评价原文为准。

## 免责声明

- 标签为机器归纳，可能误判。
- 选课评价摘录自往届资料，去除隐私信息和重复，观点属于原作者，本站不背书。
- 负面标签默认隐藏，可用开关查看。
- 同名老师默认视作同一人，仅当明显为两人时另行区分。
- 教师履历来自学校公开教师主页，仅作选课参考；如信息有误或本人希望调整，请提 Issue 联系。
- 内容仅供参考，请勿据此对老师作出人身攻击。

## 参与与反馈

站点数据由脚本自动生成，欢迎通过 Issue 反馈：

- **数据更正**（[模板](.github/ISSUE_TEMPLATE/data_correction.yml)）：教师履历 / 课程信息 / 照片有误，或同名老师需要合并拆分。请尽量附上可核实的依据。
- **错误报告**（[模板](.github/ISSUE_TEMPLATE/bug_report.yml)）：页面功能或显示异常。
- **隐私与删除请求**：可在「数据更正」模板中选择对应类型，无需公开敏感细节。

评价原文按「保留原意、不改写」原则收录，因此对评价内容的更正通常只做**标注或补充说明**。

### 页面评论（giscus）

每位老师的详情页底部有一个评论区，由 [giscus](https://giscus.app) 承载：

- 评论保存为仓库的 **GitHub Discussions**，不在本站数据库里，站点仍是纯静态、无后端；
- 讨论串标题 = 老师姓名（`mapping = specific`），所以评论会自动挂到对应老师名下；
- 读者需用 **GitHub 账号登录**后才能发表，没有匿名入口，也算一层基本的反滥用；
- 评论**不计入**「评价数」统计——只统计表格与指南中去重后的评价；
- 主题跟随系统深浅色自动切换。

首次启用需要在仓库上安装 giscus App：<https://github.com/apps/giscus> → Install → 选择本仓库。
配置写死在 [assets/app.js](assets/app.js) 的 `GISCUS` 常量里（`repoId` / `categoryId`），换仓库时同步改这三处。

## 发布到 GitHub Pages

仓库根目录即站点根目录（零构建），已配置 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)：

- 推送到 `main` 或手动 `workflow_dispatch` 触发；
- `actions/configure-pages` 在首次运行时开启 Pages（Source = GitHub Actions）；
- `actions/upload-pages-artifact` 打包根目录 → `actions/deploy-pages` 发布。

> 若工作流首跑报 `Create Pages site failed. Error: Resource not accessible by integration`，说明默认令牌无权代建 Pages：到仓库 **Settings → Pages → Source** 手动选一次 **GitHub Actions**，再重跑工作流即可。

`main` 已开启分支保护（对管理员同样生效）：**禁止 force push、禁止删除分支**，但不要求 PR 评审，所以仍然可以直接 `git push`。这样即使误敲 `--force` 也只会被拒绝，不会把已发布的历史冲掉。

若想改用分支发布：仓库 Settings → Pages → Source 选 `Deploy from a branch`，分支选 `main`、目录选 `/(root)`（`.nojekyll` 已就位）。

## 许可

代码以 [MIT](LICENSE) 许可发布，可自由使用与修改。

站点收录的**评价原文**来自同学自发填写的选课交流文档，**教师履历**来自学校公开教师主页，二者版权归原作者 / 原出处，不在 MIT 授权范围内，仅供校内交流参考。
