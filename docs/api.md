> v4多分路接口见 [all-lanes-api.md](all-lanes-api.md)，机器可读规范为openapi.json；以下为历史版本记录。

# 中路英雄选择助手接口规范

接口前缀为 `/api/v1`，请求与响应使用UTF-8 JSON。所有ID为字符串。下列接口在本地与部署环境使用相同实现；响应返回data_version、rule_version和revision用于核对上下文。机器可读定义见 `openapi.json`。

## 公共请求

```json
{
  "lane": "中路",
  "enemy_ids": ["112", "153"],
  "excluded_ids": [],
  "revision": 1
}
```

lane只接受中路。enemy_ids最多5个、excluded_ids最多133个，不得含重复或未知ID；两集合不能重叠。revision必须为非负安全整数。guide和ask额外接受hero_id，必须是30名中路候选之一，且不属于敌方或不可选集合。

## 接口清单

| 方法与路径 | 用途 | 返回关键内容 |
| --- | --- | --- |
| GET `/health` | 健康与问答模式 | status、qa_mode、hero_count、mid_count |
| GET `/catalog` | 加载完整英雄目录和候选范围 | heroes、mid_ids、metadata |
| POST `/recommend` | 计算有明确依据或风险的候选 | candidates、excluded、hidden_count、enemy_count、state、changes |
| POST `/guide` | 查询已查看或已选英雄的资料 | hero、builds、tactics、assessment、sources |
| POST `/ask` | 当前英雄与阵容下问答 | answer、details、mode、sources、suggestions、answer_version |
| POST `/analysis` | 整套阵容分析，可不选己方英雄 | answer、details、mode、sources、team、changes、answer_version |

recommend在enemy_ids为空时返回 `state=awaiting_enemies`、空candidates；界面显示输入引导。excluded列出被排除的候选及原因。

候选结构包含：hero_id、name、rank、tied、group、group_label、score、positive_count、risk_count、pending_count、reason、advantages、risks、pending。三类依据包含涉及英雄、摘要、关系ID与来源链接。排序是产品规则，不能把score显示为百分比。

guide请求示例：

```json
{"lane":"中路","enemy_ids":["112"],"excluded_ids":[],"revision":2,"hero_id":"142"}
```

builds每套包含option、label、items、source_note，其中items包含item_id、name、summary。元流之子两套用户补充方案优先于官网原始五件列表。assessment始终基于本次请求计算，缺少敌方时返回信息不足。

ask在guide请求上增加question，长度1至800字符；可选history最多6条，每条role为user或assistant，content不超过1500字符。首版资料问答按当前快照响应，历史文字不改变官方关系或评分。

```json
{"lane":"中路","enemy_ids":["112"],"excluded_ids":[],"revision":2,"hero_id":"142","question":"为什么推荐安琪拉？"}
```

问答mode为knowledge、model或knowledge_fallback。模型未配置时为knowledge，前端必须如实展示。模型失败返回可用资料回答及fallback_reason，不让排序和攻略一起失败。默认JSON一次性响应，首版不实现SSE。

## 错误与状态码

错误统一返回 `{"error":{"code":"INVALID_INPUT","message":"中文说明"}}`。

| HTTP | 情况 |
| --- | --- |
| 400 | JSON不合法、ID未知、超过5人、重复、上下文冲突或必填字段缺失 |
| 404 | 不存在的接口或英雄攻略 |
| 405 | 方法错误 |
| 413 | 请求体超过32KiB |
| 415 | POST非application/json |
| 500 | 未预期的内部错误，不回传堆栈或密钥 |

客户端收到新输入即淘汰旧revision响应，包括回答与英雄详情。HTTP成功并不代表资料经过独立实战验证；元数据保留快照日期与版本标注。

## 第二版接口补充

- `/recommend`只返回`positive_count > 0 || risk_count > 0`的候选，`hidden_count`为可用但未命中明确关系的人数。`state=no_evidence`表示敌方非空但无合格结果，不补零分候选。待核关系不算明确依据；有正负关系但净分为0仍展示。
- `/recommend`和`/analysis`可接受`previous_enemy_ids`（最多5人）与`previous_excluded_ids`（最多133人，默认空数组）；按同样的人数、去重、已知英雄及集合冲突规则校验。无上一轮或集合未变化时`changes=null`。
- `changes`包含`summary`、新增/移除英雄名字、`entered`、`left`、`movements`、`old_leaders`和`new_leaders`。排名变化由规则引擎计算，风险项不会被称为优先推荐。
- `/analysis`使用公共请求，`hero_id`可选；提供时必须是当前可选中路。`team`包含`enemies`、`concerns`、`coverage`、`total`和说明。每名敌人附技能、关键词索引、官网来源及快照日期。
- `/ask`按问题中的英雄名和别名提取相关资料；结果列表没有的英雄也可被查询。`details`为可选补充文字，前端默认折叠。`answer_version=2`标记新的回答格式。
- AI回答与阵容分析仍使用`knowledge / model / knowledge_fallback`三个模式。模型失败不改变HTTP成功响应，前端按实际mode标注。正文不展示英雄编号、来源ID或检索术语。
- 用户已选英雄未上榜时仍可使用`/guide`与`/ask`，但敌方占用/排除的英雄不能被选为己方。

## 第三版：联网问答

`/ask`新增`mode=out_of_scope`，正文固定“该问题我无法解答”，sources为空，不调用模型或搜索。话题判定结合英雄别名、游戏词与近期用户对话；属于规则路由，复杂歧义仍可能误判。

配置DeepSeek后，对具体场景、版本及超出本地覆盖的问题触发Search/Fetch，本轮排序解释不联网。沿用`LLM_API_KEY`，`WEB_SEARCH_ENABLED=false`可关闭联网。后台每题最多2次搜索、3篇正文，搜索与读取共10秒预算，模型20秒；默认非思考模式。

返回`research.status`：not_needed / unavailable / failed / empty / unreadable / partial / success。联网失败不是没有官方答案；只有可读取的相关正文才交给模型。已知超过366天的攻略被过滤，未提供日期的保留但标明未知；这并不保证与当前游戏版本一致。

网页source新增kind（official_web或community_web）、published_at与retrieved_at。模型使用[S1]等正文引用，`citation_map`映射到真实标题、URL、来源类型和日期；前端渲染链接。details仍可折叠，关键来源可在来源区查看。引用校验只保证链接属于本次材料，并不能证明所有语义判断都正确。

模型失败返回`fallback_code=timeout/provider/validation`及可见的fallback_reason，服务端只记录原因类别，不记录问题正文、密钥或网页内容。出装困难回退使用原因分支与必要追问，不重复默认六件装。

### 引用自动修复

模型回答中的引用缺失、来源编号无效或正文引用与source_ids不一致时，服务端最多追加一次修复调用，复用已有搜索正文；两次模型调用共享20秒超时预算。修复成功仍返回`mode: model`，无需前端额外请求。失败仍返回`knowledge_fallback`；`fallback_code`保留`validation | timeout | provider`，`fallback_reason`给出用户可读的具体原因。客户端优先显示`fallback_reason`，仅在其为空时显示`research.message`，避免重复提示。
