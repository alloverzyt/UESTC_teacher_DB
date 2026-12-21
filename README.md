# UESTC 教师评价库

[![declauded](https://raw.githubusercontent.com/delip/declauded/main/declauded.svg)](https://github.com/delip/declauded)
[![Code: MIT](https://img.shields.io/badge/Code-MIT-238636)](LICENSE)
[![Database: No AI / Agents](https://img.shields.io/badge/Database-No_AI_%2F_Agents-b42318)](DATA-LICENSE.md)
[![Release](https://img.shields.io/github/v/release/alloverzyt/UESTC_teacher_DB)](https://github.com/alloverzyt/UESTC_teacher_DB/releases)
[![Stars](https://img.shields.io/github/stars/alloverzyt/UESTC_teacher_DB?style=flat)](https://github.com/alloverzyt/UESTC_teacher_DB/stargazers)
![教师](https://img.shields.io/badge/教师-2001-2563eb) ![课程](https://img.shields.io/badge/课程-1421-6366f1) ![评价](https://img.shields.io/badge/教师评价-1323-078775) ![课程建议](https://img.shields.io/badge/课程建议-118-007e99)

**[进入教师评价库](https://alloverzyt.github.io/UESTC_teacher_DB/)** · [课程建议](https://alloverzyt.github.io/UESTC_teacher_DB/#/notes) · [44 秒演示](https://alloverzyt.github.io/UESTC_teacher_DB/media/uestc-teacher-db.mp4) · [更新说明](RELEASE-v3.1.0.md)

面向电子科技大学同学的非官方选课参考工具。界面参考 [OIerDb](https://github.com/OIerDb-ng/OIerDb)。

## 查询

- 输入教师姓名、全拼或首字母，按分类和标签筛选。详情页可展开授课来源、查看评价和教师主页资料。
- 粘贴多位教师姓名，或分行输入 `微积分：高建、李红` 和 `体育：马强、梁媛`。一次最多 20 人。按本课评价标签推荐等级排序，同级按评价数。标签不是教学质量评分，请阅读原文并核对学期和同名情况。
- 「课程建议」单独保留没有明确指向具体教师的选课经验，不参与教师排名。教师详情页可通过 GitHub Discussions 公开留言，注意保护个人信息。

## 许可与部署

**代码 MIT，数据 No AI / No Agent。** 仅允许自然人为个人选课查阅。禁止任何 AI、Agent、模型提供方或其代理使用、下载、抓取、训练或传播本数据库。见 [代码许可](LICENSE) 与 [数据条款](DATA-LICENSE.md)。第三方内容仍归原权利人。发现错误或申请移除，请通过 [Issues](https://github.com/alloverzyt/UESTC_teacher_DB/issues) 联系维护者。

GitHub Actions 发布完整前端与演示视频到 GitHub Pages。`bundle/runtime.aesgcm` 是运行数据的 AES-256-GCM 加密副本。满木仅运行解密查询 API，使用同一份密文和服务器独立密钥，不向浏览器发送密钥。仓库不包含新资料原件、构建输入或密钥。旧版本公开过的记录可能存在于历史和第三方副本中。

维护者自托管时须提供自有数据与密钥，设置 `UESTC_DB_PRIVATE_DIR`、`UESTC_DB_KEY_PATH`，运行 `node server/check.cjs` 和 `node server/start.cjs`。本机访问 http://127.0.0.1:8123/ 。线上设置 HTTPS 接口地址 `PUBLIC_ORIGIN`、页面根地址 `PAGES_URL` 和 `API_ONLY=1`。不要将项目目录作为静态文件根目录发布。
