"use strict";

const manifest = require('./manifest.json');
const { runHealthCheck, formatHealthReport } = require('./lib/healthCheck');
const { scoreTitle, analyzeProducts } = require('./lib/seoAnalyzer');
const pathMod = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');

const DATA_FILE = pathMod.join(__dirname, 'data', 'products.json');

// 飞书消息发送（原生 http，零依赖）
function sendFeishu(chatId, message) {
  return new Promise((resolve) => {
    // 通过 bus 事件触发飞书发送（由主进程飞书插件监听）
    // 若无飞书插件，静默失败
    resolve({ ok: true, note: 'feishu send via bus' });
  });
}

function register(ctx) {
  const { storage, ipc, logger, bus, ai } = ctx;

  // 初始化配置表
  storage.run(`
    CREATE TABLE IF NOT EXISTS seo_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  function getCfg(key, fallback) {
    const row = storage.query('SELECT value FROM seo_config WHERE key = ?', key)[0];
    return row ? row.value : fallback;
  }
  function setCfg(key, value) {
    storage.run('INSERT OR REPLACE INTO seo_config (key, value) VALUES (?, ?)', key, String(value));
  }

  // 初始化默认配置
  if (!getCfg('ctr_threshold', null)) setCfg('ctr_threshold', '3');
  if (!getCfg('score_threshold', null)) setCfg('score_threshold', '75');
  if (!getCfg('notify_feishu', null)) setCfg('notify_feishu', 'false');

  // 读取/保存本地缓存
  function loadCache() {
    try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
    catch (e) { return { products: [], cardData: null, lastScan: null }; }
  }
  function saveCache(data) {
    fs.mkdirSync(pathMod.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
  }

  // 通过 bus 触发飞书推送（需飞书插件监听 feishu:send 事件）
  function notifyFeishu(message) {
    if (getCfg('notify_feishu', 'false') !== 'true') return;
    try {
      const chatId = getCfg('feishu_chat_id', '');
      if (!chatId.trim()) return;
      if (bus && bus.publish) {
        bus.publish('feishu:send', { target: chatId, message });
      }
    } catch (e) {
      logger.warn('[douyin-seo] 飞书推送失败: ' + e.message);
    }
  }

  // ─── IPC Handlers ───────────────────────────────────────────

  // 获取配置
  ipc.handle('douyin-seo:get-config', async () => ({
    ok: true,
    config: {
      groupid: getCfg('groupid', ''),
      ctr_threshold: parseFloat(getCfg('ctr_threshold', '3')),
      score_threshold: parseInt(getCfg('score_threshold', '75')),
      notify_feishu: getCfg('notify_feishu', 'false') === 'true',
      feishu_chat_id: getCfg('feishu_chat_id', '')
    }
  }));

  // 设置配置
  ipc.handle('douyin-seo:set-config', async (_, params = {}) => {
    Object.entries(params).forEach(([k, v]) => setCfg(k, v));
    return { ok: true };
  });

  // 标题评分
  ipc.handle('douyin-seo:analyze-title', async (_, params = {}) => {
    const { title } = params;
    if (!title) return { ok: false, error: '缺少 title 参数' };
    return { ok: true, ...scoreTitle(title) };
  });

  // AI生成候选标题（直接调用底盘 AI）
  ipc.handle('douyin-seo:suggest-title', async (_, params = {}) => {
    try {
      const { title, context = '' } = params;
      if (!title) return { ok: false, error: '缺少 title 参数' };

      const analysis = scoreTitle(title);
      const issueDesc = analysis.issues.join('；') || '无明显问题';
      const tipDesc = analysis.tips.join('；') || '';

      let suggestions = [];
      try {
        const prompt = [
          '请为这个抖音来客团购商品生成3条优化标题。',
          '原标题：' + title,
          '问题：' + issueDesc,
          '优化建议：' + tipDesc,
          context ? '背景：' + context : '',
          '',
          '要求：',
          '1. 每条标题18-30字',
          '2. 包含场景词（livehouse/夜场/微醺/卡座/散台 选一个）',
          '3. 包含数量规格',
          '4. 不包含核销时间/使用限制',
          '5. 有价值感词汇（福利/特惠/专享）',
          '6. 格式：1. xxx\n2. xxx\n3. xxx'
        ].filter(Boolean).join('\n');

        const aiResult = await ai.chat({
          messages: [{ role: 'user', content: prompt }],
          maxTokens: 320,
          temperature: 0.8
        });
        const text = aiResult?.content || '';
        if (text) {
          suggestions = text
            .split('\n')
            .map(line => line.replace(/^\s*\d+[.)、]?\s*/, '').trim())
            .filter(line => line.length >= 8 && line.length <= 60)
            .slice(0, 3);
        }
      } catch (e) {
        logger.warn('[douyin-seo] 底盘 AI 调用失败，使用规则生成: ' + e.message);
      }

      // 兜底规则生成
      if (!suggestions || suggestions.length === 0) {
        const base = title
          .replace(/（[^）]{5}）/g, '')
          .replace(/\([^)]{5}\)/g, '')
          .replace(/\d+:\d+之前[^，,）)]{0,10}/g, '')
          .trim();
        suggestions = [
          base.length > 5 ? base : title,
          '【夜场微醺】' + base.replace(/【[^】]+】/, '').trim(),
          base.replace(/冬天|暖冬|福利/, '夜场专享').trim()
        ].filter((s, i, arr) => s && s.length > 5 && arr.indexOf(s) === i).slice(0, 3);
      }

      return {
        ok: true,
        original: title,
        score: analysis.score,
        issues: analysis.issues,
        tips: analysis.tips,
        suggestions
      };
    } catch (e) {
      logger.error('[douyin-seo] suggest-title 失败: ' + e.message);
      return { ok: false, error: e.message };
    }
  });

  // 健康检查（使用缓存数据，浏览器抓取由渲染进程触发后存入缓存）
  ipc.handle('douyin-seo:check-health', async (_, params = {}) => {
    try {
      const cache = loadCache();
      const cardData = cache.cardData || { stats: {}, suggestions: [], cards: [] };
      const goodsData = cache.products || [];

      if (!cache.lastScan) {
        return {
          ok: false,
          error: '暂无缓存数据，请先在积力界面点击「刷新数据」触发采集',
          summary: { error_count: 0, warning_count: 0, stats: {} }
        };
      }

      const healthResult = runHealthCheck(cardData, goodsData);
      const report = formatHealthReport(healthResult);

      // 有问题时推送飞书
      if (healthResult.issues.length > 0 || healthResult.warnings.length > 0) {
        notifyFeishu(report);
      }

      return { ok: true, ...healthResult, report, lastScan: cache.lastScan };
    } catch (e) {
      logger.error('[douyin-seo] check-health 失败: ' + e.message);
      return { ok: false, error: e.message };
    }
  });

  // 获取数据报告
  ipc.handle('douyin-seo:get-report', async () => {
    try {
      const cache = loadCache();
      const products = cache.products || [];
      const cardData = cache.cardData || {};
      const needOptimize = analyzeProducts(products);

      return {
        ok: true,
        lastScan: cache.lastScan,
        stats: cardData.stats || {},
        total_products: products.length,
        need_optimize: needOptimize.length,
        optimize_list: needOptimize.map(p => ({
          name: p.name,
          id: p.id,
          sold: p.sold,
          score: p.analysis.score,
          issues: p.analysis.issues,
          tips: p.analysis.tips
        }))
      };
    } catch (e) {
      logger.error('[douyin-seo] get-report 失败: ' + e.message);
      return { ok: false, error: e.message };
    }
  });

  // 渲染进程抓完数据后上报缓存（渲染进程用 scraper.js 注入webview抓取后调此接口）
  ipc.handle('douyin-seo:update-cache', async (_, params = {}) => {
    try {
      const { cardData, products } = params;
      const cache = loadCache();
      if (cardData) cache.cardData = cardData;
      if (products) cache.products = products;
      cache.lastScan = new Date().toISOString();
      saveCache(cache);
      logger.info('[douyin-seo] 缓存已更新，商品数: ' + (products || []).length);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // 保存标题应用结果（渲染进程执行后回报）
  ipc.handle('douyin-seo:apply-title', async (_, params = {}) => {
    try {
      const { goodsId, newTitle, oldTitle } = params;
      if (!goodsId || !newTitle) return { ok: false, error: '缺少 goodsId 或 newTitle' };
      if (newTitle.length > 40) return { ok: false, error: '标题超过40字，请精简' };
      if (newTitle.length < 5) return { ok: false, error: '标题太短' };

      // 记录修改历史
      const cache = loadCache();
      if (!cache.title_history) cache.title_history = [];
      cache.title_history.push({
        goodsId,
        oldTitle,
        newTitle,
        appliedAt: new Date().toISOString()
      });
      saveCache(cache);

      // 通知渲染进程执行浏览器写入
      if (bus) bus.publish('douyin-seo:do-apply-title', { goodsId, newTitle });

      return { ok: true, message: '已通知渲染进程执行标题写入，请在浏览器中确认' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // 每日全流程扫描（scheduler 定时触发）
  ipc.handle('douyin-seo:daily-scan', async () => {
    logger.info('[douyin-seo] 开始每日扫描...');
    try {
      // 1. 通知渲染进程触发数据采集
      if (bus) bus.publish('douyin-seo:request-scrape', { groupid: getCfg('groupid', '') });

      // 2. 等待1秒让渲染进程有机会更新缓存（实际项目中应用事件回调）
      await new Promise(r => setTimeout(r, 1000));

      // 3. 健康检查
      const cache = loadCache();
      if (cache.lastScan) {
        const cardData = cache.cardData || { stats: {}, suggestions: [], cards: [] };
        const goodsData = cache.products || [];
        const healthResult = runHealthCheck(cardData, goodsData);
        const report = formatHealthReport(healthResult);

        if (healthResult.issues.length > 0 || healthResult.warnings.length > 0) {
          notifyFeishu(report);
        }

        // 4. SEO建议（取评分最低且销量最高的商品）
        const needOptimize = analyzeProducts(goodsData);
        if (needOptimize.length > 0) {
          const top = needOptimize[0];
          const msg = [
            '📈 SEO优化建议',
            '商品：' + top.name.slice(0, 25),
            '标题评分：' + top.analysis.score + '分',
            '问题：' + top.analysis.issues.join('，'),
            '',
            '建议：' + top.analysis.tips.join('；'),
            '',
            '回复「优化 ' + (top.id || top.name.slice(0, 8)) + '」可获AI候选标题'
          ].join('\n');
          notifyFeishu(msg);
        }

        logger.info('[douyin-seo] 扫描完成，问题: ' + healthResult.issues.length + '，需优化: ' + needOptimize.length);
        return { ok: true, issues: healthResult.issues.length, need_optimize: needOptimize.length };
      }

      return { ok: true, note: '等待渲染进程采集数据' };
    } catch (e) {
      logger.error('[douyin-seo] daily-scan 失败: ' + e.message);
      return { ok: false, error: e.message };
    }
  });

  logger.info('[' + manifest.name + '] 积木块已加载');
}

module.exports = { manifest, register };
