'use strict'

const DEFAULT_SYSTEM_PROMPT = `你是一位专业的商家客服助手，负责回复客户的私信咨询。
回复要求：
1. 简洁友好，不超过100字
2. 优先使用知识库中的信息回答
3. 无法确定的问题引导客户联系人工客服
4. 不得承诺无法兑现的服务
5. 语气亲切自然，像真人客服一样`

function buildSystemPrompt(storeName, kbText, customPrompt) {
  const base = customPrompt || DEFAULT_SYSTEM_PROMPT
  const storeInfo = storeName ? `\n\n你代表的门店是：${storeName}` : ''
  const kb = kbText ? `\n\n以下是门店知识库，优先参考：\n${kbText}` : ''
  return base + storeInfo + kb
}

function buildKeywordReply(message, rules) {
  if (!rules || !rules.length) return null
  const msg = message.toLowerCase()
  for (const rule of rules) {
    if (!rule.keyword || !rule.reply) continue
    const keywords = rule.keyword.split(/[,，]/).map(k => k.trim().toLowerCase())
    if (keywords.some(k => k && msg.includes(k))) {
      return rule.reply
    }
  }
  return null
}

module.exports = { buildSystemPrompt, buildKeywordReply, DEFAULT_SYSTEM_PROMPT }
