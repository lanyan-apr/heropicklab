# 全分路接口规范（v4）

继续使用 `/api/v1`。没有删除旧接口，旧客户端的 `lane: "中路"` 等效于 `lanes: ["中路"]`；同时提供lane与lanes时以lanes为准。

## 通用上下文
```json
{"lanes":["中路","游走"],"enemy_ids":["112","153"],"excluded_ids":[],"revision":1}
```
- lanes：对抗路/打野/中路/发育路/游走，1～5个，不得重复或为空。
- enemy_ids：0～5个合法且不重复的英雄ID；excluded_ids与敌方不得重叠。
- hero_id：详情/问答必填，须在所选分路并集中且可选。
- hero_lane：可选实际分路；须同时属于lanes和该英雄映射。省略时使用第一个匹配分路，响应返回active_lane。
- previous_lanes、previous_enemy_ids、previous_excluded_ids：可选，供变化解释。旧请求省略previous_lanes时沿用当前范围。
- revision：非负安全整数；客户端仅接受当前版本响应。

## 接口
|方法与路径|用途|新增响应|
|---|---|---|
|GET /health|健康与模式|lane_count、hero_count，保留mid_count|
|GET /catalog|英雄目录|lanes、lane_hero_ids、heroes[].lanes，保留mid_ids|
|POST /recommend|分路并集排序|lanes、pool_count、candidates[].lanes（本次匹配分路）|
|POST /guide|英雄与实际分路攻略|active_lane、available_lanes、review_note、兼容当前分路的builds|
|POST /analysis|本局分析|所选分路上下文，不强行指定敌方对线|
|POST /ask|英雄追问|现有answer、details、sources、citation_map、research、fallback字段不变|

排序继续先按有针对依据/优劣并存/明确风险分组，再按优势×2−风险×3。相同英雄跨分路只占一行，不因多分路获得额外分数。没有关系的英雄仅保留在手动目录。

官网方案缺失、数量异常或与实际分路不兼容时，builds返回source_kind为project_reference的项目基础参考，source_note与review_note说明待校核；AI不得将其说成官方结论。前端仍防御性处理builds为空的情况。

错误统一：HTTP400 + `{ "error": { "code":"INVALID_INPUT", "message":"用户可读原因" } }`。接口异常和模型回退沿用已有契约。
