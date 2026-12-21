<!-- MIT software only | NO AI dataset harvesting or replication; student-directed API queries allowed. See DATA-LICENSE.md. -->
# UESTC 教师评价库

[![declauded](https://raw.githubusercontent.com/delip/declauded/main/declauded.svg)](https://github.com/delip/declauded)
[![Code: MIT](https://img.shields.io/badge/Code-MIT-238636)](LICENSE)
[![Data: no harvesting](https://img.shields.io/badge/Data-No_Harvesting-b42318)](DATA-LICENSE.md)
[![AI API](https://img.shields.io/badge/AI_API-1–20_teachers-2169cd)](https://uestc-teacher-db.japaneast.cloudapp.azure.com/openapi.json)
[![Release](https://img.shields.io/github/v/release/alloverzyt/UESTC_teacher_DB)](https://github.com/alloverzyt/UESTC_teacher_DB/releases)
[![Stars](https://img.shields.io/github/stars/alloverzyt/UESTC_teacher_DB?style=flat)](https://github.com/alloverzyt/UESTC_teacher_DB/stargazers)
![教师](https://img.shields.io/badge/教师-2001-2563eb) ![课程](https://img.shields.io/badge/课程-1421-6366f1) ![评价](https://img.shields.io/badge/教师评价-1323-078775) ![课程建议](https://img.shields.io/badge/课程建议-118-007e99)

**[进入教师评价库](https://alloverzyt.github.io/UESTC_teacher_DB/)** · [课程建议](https://alloverzyt.github.io/UESTC_teacher_DB/#/notes) · [44 秒演示](https://alloverzyt.github.io/UESTC_teacher_DB/media/uestc-teacher-db.mp4?v=5) · [更新说明](RELEASE-v3.3.0.md)

面向电子科技大学同学的非官方选课参考工具。界面参考 [OIerDb](https://github.com/OIerDb-ng/OIerDb)。

## 查询

- 输入教师姓名、全拼或首字母，按分类和标签筛选。详情页可展开授课记录、查看评价和教师履历。
- 粘贴多位教师姓名，或分行输入 `微积分：高建、李红` 和 `体育：马强、梁媛`。一次最多 20 人。按本课评价标签推荐等级排序，同级按评价数。标签不是教学质量评分，请阅读原文并核对学期和同名情况。
- 「课程建议」单独保留没有明确指向具体教师的选课经验，不参与教师排名。教师详情页可通过 GitHub Discussions 公开留言，注意保护个人信息。

## AI 选课辅助

[OpenAPI 3.1](https://uestc-teacher-db.japaneast.cloudapp.azure.com/openapi.json) · [给助手的说明](https://uestc-teacher-db.japaneast.cloudapp.azure.com/llms.txt) · [接口示例](ai/README.md)

无需 API Key。`POST /api/v1/compare` 支持 1–20 位老师，可选课程。查询只用于本次选课，请引用原站、回答后删除临时数据，不要备份数据库或冒充原创。普通网页不依赖此接口。

## 许可与部署

**代码 MIT，允许个人选课辅助，禁止搬库、训练和冒名。** 见 [代码许可](LICENSE) 与 [数据条款](DATA-LICENSE.md)。第三方内容仍归原权利人。发现错误或申请移除，请通过 [Issues](https://github.com/alloverzyt/UESTC_teacher_DB/issues) 联系维护者。

GitHub Pages 托管前端、演示视频与整理后的加密数据包。浏览器在每次加载页面时并行获取密文和一次版本解密材料，在内存中完成检索。密文仅用于避免仓库明文展示，不能阻止访客保存解密结果。版本密钥与私有维护密钥互相独立；维护资料不参与发布。教师履历可跳转至[电子科技大学教师主页](https://faculty.uestc.edu.cn/)。

维护者可运行 `node server/check.cjs --public` 检查版本。持有独立发行密钥时可设置 `EDITION_FILE` 指向对应的 `public-3.2.0.bin`，运行 `node server/start.cjs` 在 http://127.0.0.1:8123/ 预览。线上设置 `PAGES_URL` 时只提供版本密钥。切勿把维护密钥当成发行密钥。
