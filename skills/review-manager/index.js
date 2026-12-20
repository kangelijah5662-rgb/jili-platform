'use strict'

/**
 * 评价管理积木
 * 功能：采集评价、存储管理、通过底盘AI生成回复、Webview注入
 */

const fs = require('fs')
const path = require('path')
const manifest = require('./manifest.json')
const { initSchema, upsertReviews, listReviews, markReplied, deleteReview, getStats, fetchReviewsMock } = require('./lib/review')
const { buildPrompt, generateReply, generateBatch } = require('./lib/reply')

function register(ctx) {
  const { storage, ipc, bus, logger, ai } = ctx

  initSchema(storage)

  // ===== AI评价回复（统一走底盘 AI）=====

  // 获取底盘 AI 函数
  function getAiChat() {
    return async (messages) => ai.chat({ messages, maxTokens: 300, temperature: 0.7 })
  }

  // 单条AI回复生成
  ipc.handle('review:ai-reply', async (_, { tenantId, reviewText, platform = 'general', tone = 'friendly', useKb = true }) => {
    try {
      let kbText = ''
      if (useKb && tenantId) {
        try {
          // 从知识库积木获取文本（直接查库）
          const rows = storage.query(
            'SELECT title, content FROM knowledge_base WHERE tenant_id = ? AND category != ? ORDER BY sort_order ASC LIMIT 20',
            tenantId, 'disabled'
          )
          kbText = rows.map(r => `${r.title}：${r.content}`).join('\n') || '（知识库为空）'
        } catch { kbText = '' }
      }
      const reply = await generateReply({ reviewText, platform, tone, kbText, aiChat: getAiChat() })
      return { ok: true, reply }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 批量AI回复生成
  ipc.handle('review:ai-reply-batch', async (_, { tenantId, reviews, platform = 'general', tone = 'friendly', useKb = true }) => {
    try {
      let kbText = ''
      if (useKb && tenantId) {
        try {
          const rows = storage.query(
            'SELECT title, content FROM knowledge_base WHERE tenant_id = ? ORDER BY sort_order ASC LIMIT 20',
            tenantId, 'disabled'
          )
          kbText = rows.map(r => `${r.title}：${r.content}`).join('\n') || ''
        } catch { kbText = '' }
      }
      const results = await generateBatch({
        reviews, platform, tone, kbText,
        aiChat: getAiChat(),
        onProgress: (done, total) => bus.publish('review:ai-reply:progress', { done, total })
      })
      return { ok: true, results }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // 获取 Prompt 预览（不调AI，仅构建prompt）
  ipc.handle('review:build-prompt', (_, opts) => {
    try {
      return { ok: true, prompt: buildPrompt(opts) }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  // ===== 评价采集与管理 =====

  ipc.handle('review:fetch', async (_, { tenantId, platform, options = {} }) => {
    try {
      bus.publish('review:fetch:request', { tenantId, platform, options })
      const reviews = await fetchReviewsMock(platform, options)
      const saved = upsertReviews(storage, reviews.map(r => ({ ...r, tenantId })))
      logger.info(`[review-manager] 采集 ${platform} 评价 ${saved} 条`)
      return { ok: true, count: saved, reviews }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  ipc.handle('review:list', (_, opts) => {
    try {
      return { ok: true, reviews: listReviews(storage, opts) }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  ipc.handle('review:reply', async (_, { tenantId, reviewId, platform, tone = 'friendly', useKb = true }) => {
    try {
      const review = storage.query('SELECT * FROM reviews WHERE id = ? AND tenant_id = ?', reviewId, tenantId)[0]
      if (!review) return { ok: false, error: '评价不存在' }
      let kbText = ''
      if (useKb) {
        try {
          const rows = storage.query('SELECT title, content FROM knowledge_base WHERE tenant_id = ? ORDER BY sort_order ASC LIMIT 20', tenantId)
          kbText = rows.map(r => `${r.title}：${r.content}`).join('\n')
        } catch { }
      }
      const reply = await generateReply({ reviewText: review.content, platform: review.platform, tone, kbText, aiChat: getAiChat() })
      return { ok: true, reply, reviewId }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  ipc.handle('review:batch-reply', async (_, { tenantId, platform, tone = 'friendly', useKb = true, limit = 20 }) => {
    try {
      const pending = listReviews(storage, { tenantId, platform, replied: false, limit })
      let kbText = ''
      if (useKb) {
        try {
          const rows = storage.query('SELECT title, content FROM knowledge_base WHERE tenant_id = ? ORDER BY sort_order ASC LIMIT 20', tenantId)
          kbText = rows.map(r => `${r.title}：${r.content}`).join('\n')
        } catch { }
      }
      const results = await generateBatch({
        reviews: pending.map(r => ({ id: r.id, reviewText: r.content })),
        platform, tone, kbText,
        aiChat: getAiChat(),
        onProgress: (done, total) => bus.publish('review:batch-reply:progress', { done, total })
      })
      logger.info(`[review-manager] 批量回复 ${results.length} 条`)
      return { ok: true, results }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })

  ipc.handle('review:mark-replied', (_, { tenantId, id, replyText }) => ({
    ok: markReplied(storage, { id, tenantId, replyText })
  }))

  ipc.handle('review:delete', (_, { tenantId, id }) => ({
    ok: deleteReview(storage, { id, tenantId })
  }))

  ipc.handle('review:stats', (_, { tenantId, platform }) => ({
    ok: true, stats: getStats(storage, { tenantId, platform })
  }))

  // ===== Webview 注入 =====
  const bridgeScript = `
    window.__jili_ai_chat = function(messages) {
      return new Promise(function(resolve, reject) {
        var id = '__jili_cb_' + Date.now();
        window[id] = function(result) { delete window[id]; resolve(result); };
        window.postMessage({ type: '__jili:ai:chat', messages: messages, cbId: id }, '*');
      });
    };
  `

  function getInjectScript(platform) {
    const file = platform === 'meituan'
      ? path.join(__dirname, 'inject-meituan.js')
      : path.join(__dirname, 'inject-douyin.js')
    if (!fs.existsSync(file)) return null
    return bridgeScript + '\n' + fs.readFileSync(file, 'utf8')
  }

  ipc.handle('review:inject-script', (_, { platform }) => {
    const script = getInjectScript(platform || 'douyin')
    if (!script) return { ok: false, error: '注入脚本不存在' }
    return { ok: true, script }
  })

  logger.info('[review-manager] 积木注册完成')
}

module.exports = { manifest, register }
