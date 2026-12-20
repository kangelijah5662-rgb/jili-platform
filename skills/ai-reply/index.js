"use strict";

const manifest = require('./manifest.json');
const { parseReplies, buildSystemPrompt, buildUserMessage, defaultPrompt } = require('./lib/replyBuilder');

function register(ctx) {
  const { storage, ipc, logger, ai } = ctx;

  function normalizeKbText(result) {
    if (!result) return '';
    if (typeof result === 'string') return result;
    if (typeof result.text === 'string') return result.text;
    return '';
  }

  // 初始化配置表
  storage.run(`
    CREATE TABLE IF NOT EXISTS ai_reply_config (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  // 辅助：读配置
  function getCfg(key, fallback) {
    const row = storage.query('SELECT value FROM ai_reply_config WHERE key = ?', key)[0];
    return row ? row.value : fallback;
  }
  function setCfg(key, value) {
    storage.run('INSERT OR REPLACE INTO ai_reply_config (key, value) VALUES (?, ?)', key, String(value));
  }

  // 初始化默认值
  if (!getCfg('prompt', null)) setCfg('prompt', defaultPrompt());
  // 生成回复
  ipc.handle('ai-reply:generate', async (_, params = {}) => {
    try {
      const { storeName, rating, content, platform = 'douyin', tenantId = 'default', kbText } = params;
      if (!content && !rating) return { ok: false, error: '评价内容或评分不能为空' };

      // 自动拉取知识库（如果没有手动传入 kbText，且 knowledge-base 积木已启用）
      let resolvedKbText = kbText || '';
      if (!resolvedKbText) {
        try {
          const kbResult = await ipc.invoke('kb:text', { tenantId });
          resolvedKbText = normalizeKbText(kbResult);
          if (resolvedKbText) {
            logger.info('[ai-reply] 自动加载知识库，字数: ' + resolvedKbText.length);
          }
        } catch (e) {
          // knowledge-base 积木未加载，跳过
        }
      }

      const prompt = getCfg('prompt', defaultPrompt());
      const systemPrompt = buildSystemPrompt(prompt, storeName || getCfg('store_name', ''), resolvedKbText);
      const userMsg = buildUserMessage({ storeName, rating, content, platform });

      const aiResult = await ai.chat({
        systemPrompt,
        messages: [{ role: 'user', content: userMsg }],
        maxTokens: 400,
        temperature: 0.8
      });
      const text = aiResult?.content || '';
      const usedModel = aiResult?.model || 'active-config';
      if (!text) return { ok: false, error: '底盘 AI 未返回内容，请先在设置中确认已激活可用模型' };

      const candidates = parseReplies(text);
      logger.info('[ai-reply] 生成回复成功，model: ' + usedModel);
      return { ok: true, candidates, auto_reply: candidates[0], model: usedModel };
    } catch (e) {
      logger.error('[ai-reply] 生成失败: ' + e.message);
      return { ok: false, error: e.message };
    }
  });

  // 读取配置
  ipc.handle('ai-reply:get-config', (_, {} = {}) => ({
    ok: true,
    config: {
      storeName: getCfg('store_name', '')
    }
  }));

  // 写入配置
  ipc.handle('ai-reply:set-config', (_, params = {}) => {
    try {
      if (params.storeName !== undefined) setCfg('store_name', params.storeName);
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  // 读取Prompt
  ipc.handle('ai-reply:get-prompt', (_, {} = {}) => ({
    ok: true, prompt: getCfg('prompt', defaultPrompt())
  }));

  // 写入Prompt
  ipc.handle('ai-reply:set-prompt', (_, { prompt } = {}) => {
    if (!prompt) return { ok: false, error: 'prompt不能为空' };
    setCfg('prompt', prompt);
    return { ok: true };
  });

  // 测试生成（用于配置页验证）
  ipc.handle('ai-reply:test', async (_, {} = {}) => {
    return ipc.invoke('ai-reply:generate', {
      storeName: getCfg('store_name', '测试门店'),
      rating: 5,
      content: '环境很好，服务不错，下次还会来！',
      platform: 'douyin'
    });
  });

  logger.info('[ai-reply] 积木注册完成');
}

module.exports = { manifest, register };
