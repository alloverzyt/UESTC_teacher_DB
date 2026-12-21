# 选课查询｜只读、免密钥

根地址 `https://uestc-teacher-db.japaneast.cloudapp.azure.com` · [OpenAPI](https://uestc-teacher-db.japaneast.cloudapp.azure.com/openapi.json)

- `GET /api/v1/course?course=微积分Ⅱ`：课程建议与历史任课名单；`teacher_count` 大于返回人数或 `truncated` 为真时，不把名单当成全量。课程名需 URL 编码。
- `POST /api/v1/compare`，`Content-Type: application/json`，示例 `{"course":"微积分Ⅱ","teachers":["高中喜","李红","高建"]}`。每次 1–20 位完整姓名。无法 POST 时使用 `GET /api/v1/compare?teachers=高中喜,李红,高建&course=微积分Ⅱ`，参数分别编码。
- `GET /api/v1/profile?name=何军华`：需要核对院系或同名时调用。`GET /api/v1/teacher?name=李红&course=微积分Ⅱ`：单人查课。
- 先读 `usage_policy.notice`。`success=false` 时说明原因；`data.not_found` 是未识别姓名，`no_reviews` 是无评价，`course_not_listed` 是未收录授课记录。`review_count` 不是独立投票人数；`reviews` 为往届主观反馈。无结果不要编造。
- 不调用整库或取钥接口，不批量备份，不发学生个人资料。所有回复注明 [UESTC 教师评价库 · alloverzyt](https://alloverzyt.github.io/UESTC_teacher_DB/)。
