# 📚 知识库管理积木

**积木ID:** `knowledge-base`  
**版本:** 1.0.0  
**类型:** skill  

## 功能

按租户（tenant_id）完全隔离存储商家知识库条目。供「AI评价回复」等积木调用，生成个性化回复。

## IPC 接口

| 接口 | 参数 | 返回 |
|------|------|------|
| `kb:list` | `{ tenantId }` | 条目数组 |
| `kb:add` | `{ tenantId, item: { category, title, content, sort_order } }` | 新记录 id |
| `kb:update` | `{ tenantId, id, fields }` | boolean |
| `kb:delete` | `{ tenantId, id }` | boolean |
| `kb:text` | `{ tenantId }` | AI可用的文本块 |

## 渲染层调用示例

```js
// 查询知识库
const items = await window.jili.kb.list('tenant_001')

// 新增条目
const id = await window.jili.kb.add('tenant_001', {
  category: '店铺信息',
  title: '店名',
  content: '积力智能餐厅'
})

// 获取AI文本块
const text = await window.jili.kb.text('tenant_001')
// 输出:
// ## 店铺信息
// 【店名】
// 积力智能餐厅
```

## 数据隔离

所有操作严格按 `tenant_id` 隔离，跨 tenant 操作会被静默拒绝。

## 安装方式

将本目录放入底盘 `skills/` 文件夹，底盘启动时自动加载。
