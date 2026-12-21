# v3.4.0 · 成电选课助手 Skill

请下载附件 **uestc-course-advisor.zip**，不要下载自动生成的源码包。解压后保留技能目录结构；可导入支持 Agent Skills 的客户端。脚本需 Python 3.10+，无第三方依赖。无脚本环境也可按索引读 PDF，再调用 [OpenAPI](https://uestc-teacher-db.japaneast.cloudapp.azure.com/openapi.json)。

- 附 2026 级全校本科培养方案合订本、目录和按学期定位工具。覆盖 21 个学院目录项、48 个方案章节，含大类分流与不同培养项目；11 页轮廓文字附逐页图像。
- 按已修情况核对课程和学分，结合本学期候选教学班调用教师 API，每次最多 20 人。无实时课表时只给历史参考，不代选、不提交。
- 其他入学年请使用[教务处对应年级版本](https://www.jwc.uestc.edu.cn/cyxx/pyfa.htm)。[2026 级发布页](https://www.jwc.uestc.edu.cn/info/1150/23231.htm)。校方原件不按项目 MIT 许可再授权。包中不含教师评价数据库和密钥。
