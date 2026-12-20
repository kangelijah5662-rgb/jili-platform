# 底盘 AI 调用规范

## 目标

积力底盘中的所有积木，统一复用底盘级 AI 配置。

这意味着：

- 模型接入、API 地址、API Key、激活配置，统一在底盘 `设置 -> AI 配置` 中管理
- 积木只负责业务参数、Prompt、规则、知识库、任务编排
- 积木不得自行保存或要求用户再次填写模型配置

## 统一原则

### 1. 模型归底盘

禁止在积木内部单独维护以下配置：

- `baseUrl`
- `apiKey`
- `model`
- `fallbackModel`
- `primaryModel`
- 其他等价的大模型接入字段

这些都必须由底盘统一维护。

### 2. 积木只走 `ctx.ai`

插件/积木在主进程注册时，统一通过 `ctx.ai` 调用底盘 AI。

允许：

```js
const result = await ctx.ai.chat({
  systemPrompt,
  messages: [{ role: 'user', content: prompt }],
  maxTokens: 300,
  temperature: 0.7
})
```

禁止：

- 在积木里直接发 `/chat/completions`
- 在积木里自行 new 独立 AI client
- 通过另一个“AI 积木”间接转发模型调用
- 在积木设置页中再次暴露模型接入参数

### 3. 积木配置只保留业务字段

积木可以保留这些配置：

- `store_name`
- `custom_prompt`
- `tenant_id`
- 关键词规则
- 调度规则
- 飞书通知目标
- 平台业务阈值

但不能把“大模型接入参数”混在积木配置里。

## 界面规范

如果某个积木需要 AI：

- 可以提示“当前调用底盘 AI”
- 可以提示“请先在设置中激活 AI 配置”
- 可以提供 Prompt、业务语境、知识库入口

但不能出现：

- “API 地址”
- “API Key”
- “模型名称”
- “备用模型”

这些字段必须只出现在底盘设置页。

## 当前已完成统一的积木

- `ai-reply`
- `auto-reply-private`
- `review-manager`
- `douyin-product-seo`

这些积木现在都已经直接走底盘 AI。

## 新积木开发要求

以后新增任何需要 AI 的积木，必须遵循下面流程：

1. 在积木里通过 `ctx.ai.chat(...)` 调底盘 AI
2. 在积木里只保存业务参数和 Prompt
3. 在 GUI 里不再出现模型接入字段
4. 如果没有可用 AI 配置，明确提示用户去底盘 `设置` 页处理

## 例外说明

如果未来需要支持：

- 多模型路由
- 特定积木固定某个模型
- 成本分级
- 容灾降级

也必须在底盘 AI 层实现，而不是重新把模型配置下放到积木层。
