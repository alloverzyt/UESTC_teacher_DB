<!-- MIT code | AI course selection via API allowed; no database cloning. -->
# UESTC Teacher DB · AI 查询 API

根地址：`https://uestc-teacher-db.japaneast.cloudapp.azure.com`，免密钥。可导入 [OpenAPI](https://uestc-teacher-db.japaneast.cloudapp.azure.com/openapi.json)。

```bash
curl https://uestc-teacher-db.japaneast.cloudapp.azure.com/api/v1/compare \
  -H 'Content-Type: application/json' \
  -d '{"teachers":["李红","高中喜","高建"],"course":"微积分Ⅱ"}'
```

| 路径 | 参数 |
|---|---|
| POST `/api/v1/compare` | `teachers` 1–20 个完整姓名，`course` 可选。按输入顺序返回，重复姓名合并。 |
| GET `/api/v1/teacher` | `name`，可选 `course` |
| GET `/api/v1/profile` | `name`，教师职称、院系及官网等公开信息 |
| GET `/api/v1/course` | `course`，至多 20 位教师和 20 条课程建议 |
| GET `/api/v1/stats` | 数据版号和统计，不是 API 发布版本 |

每次 API 响应含 `usage_policy.notice` 与 `success`，成功读 `data`，失败读 `error`。未识别姓名见 `not_found`。`no_reviews` 表示授课但没有评价，`course_not_listed` 表示无此课记录，都不是负面评价。`微积分2` 与 `微积分Ⅱ` 等价，不混入未分学期记录。多人查询不要把不同课程评价混算。

只提交姓名和课程，不提交学号、联系方式或整段聊天。服务不记录查询正文，返回 `Cache-Control: no-store`。客户端仍须自行控制日志、对话保留和临时文件，不能保证删除时请勿接入。禁止批量提取、复刻数据集或冒名。遵守[数据条款](../DATA-LICENSE.md)。
