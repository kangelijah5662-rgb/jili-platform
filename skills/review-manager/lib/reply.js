'use strict'

/**
 * AI评价回复核心逻辑（纯函数，通过参数注入依赖）
 */

const PLATFORM_HINTS = {
  douyin: '抖音平台，回复要简洁活泼，适合年轻用户，可以用emoji，字数控制在100字以内。',
  meituan: '美团平台，回复要专业热情，体现服务态度，字数控制在150字以内。',
  general: '通用平台，回复要真诚自然，字数控制在120字以内。'
}

const TONE_HINTS = {
  friendly:     '语气友好亲切，像朋友一样交流。',
  professional: '语气专业正式，体现品牌形象。',
  apologetic:   '语气诚恳致歉，表达改进决心。'
}

/**
 * 构建 Prompt
 */
function buildPrompt({ reviewText, platform = 'general', tone = 'friendly', kbText = '' }) {
  const platformHint = PLATFORM_HINTS[platform] || PLATFORM_HINTS.general
  const toneHint = TONE_HINTS[tone] || TONE_HINTS.friendly

  const kbSection = kbText && kbText !== '（知识库为空）'
    ? `\n\n【商家知识库】\n${kbText}\n`
    : ''

  return `你是一名专业的商家客服，需要针对顾客的评价撰写回复。

【平台规范】${platformHint}
【回复语气】${toneHint}${kbSection}
【顾客评价】
${reviewText}

请直接输出回复内容，不要加任何前缀或解释。回复要针对评价内容具体回应，不要泛泛而谈。`
}

/**
 * 生成单条评价回复
 * @param {object} opts
 * @param {string} opts.reviewText - 评价内容
 * @param {string} opts.platform - 平台类型 douyin/meituan/general
 * @param {string} opts.tone - 语气 friendly/professional/apologetic
 * @param {string} opts.kbText - 知识库文本（可选）
 * @param {function} opts.aiChat - AI调用函数 async (messages) => string
 * @returns {Promise<string>} 生成的回复
 */
async function generateReply({ reviewText, platform, tone, kbText, aiChat }) {
  if (!reviewText || !reviewText.trim()) throw new Error('评价内容不能为空')
  if (typeof aiChat !== 'function') throw new Error('aiChat 函数未注入')

  const prompt = buildPrompt({ reviewText, platform, tone, kbText })
  const result = await aiChat([
    { role: 'user', content: prompt }
  ])
  if (!result || result.error) throw new Error(result?.error || 'AI返回为空')
  return typeof result === 'string' ? result : result.content || result.text || JSON.stringify(result)
}

/**
 * 批量生成（串行，避免并发烧钱）
 */
async function generateBatch({ reviews, platform, tone, kbText, aiChat, onProgress }) {
  const results = []
  for (let i = 0; i < reviews.length; i++) {
    const { id, reviewText } = reviews[i]
    try {
      const reply = await generateReply({ reviewText, platform, tone, kbText, aiChat })
      results.push({ id, reviewText, reply, ok: true })
    } catch (e) {
      results.push({ id, reviewText, reply: '', ok: false, error: e.message })
    }
    if (typeof onProgress === 'function') onProgress(i + 1, reviews.length)
  }
  return results
}

module.exports = { buildPrompt, generateReply, generateBatch, PLATFORM_HINTS, TONE_HINTS }
