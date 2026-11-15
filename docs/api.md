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
| POST `/recommend` | 计算全部可用候选 | candidates、excluded、enemy_count、state |
| POST `/guide` | 查询已查看或已选英雄的资料 | hero、builds、tactics、assessment、sources |
| POST `/ask` | 当前英雄与阵容下问答 | answer、mode、sources、suggestions |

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
