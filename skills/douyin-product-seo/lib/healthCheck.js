"use strict";

function runHealthCheck(cardData, goodsData) {
  const issues = [];
  const warnings = [];

  // 检查1：专享价库存不足
  if (cardData.suggestions) {
    cardData.suggestions.forEach(item => {
      if (item.suggestion && item.suggestion.includes('库存') && item.stock !== null && item.stock < 5) {
        issues.push({
          type: 'low_stock',
          level: 'error',
          product: item.name,
          id: item.id,
          stock: item.stock,
          message: item.name + ' 获客卡专享价库存仅剩 ' + item.stock + '，建议立即补充',
          action: '去补充库存'
        });
      }
    });
  }

  // 检查2：建议创建专享价但未创建
  if (cardData.suggestions) {
    cardData.suggestions.forEach(item => {
      if (item.suggestion && item.suggestion.includes('专享价') && item.op === '去创建') {
        warnings.push({
          type: 'missing_exclusive_price',
          level: 'warning',
          product: item.name,
          id: item.id,
          price: item.price,
          message: item.name + ' 平台建议配置获客卡专享价，可获更多曝光',
          action: '去创建专享价'
        });
      }
    });
  }

  // 检查3：商品卡曝光=0
  if (cardData.cards) {
    cardData.cards.forEach(card => {
      if (card.exposure === 0 && card.title) {
        warnings.push({
          type: 'zero_exposure',
          level: 'warning',
          product: card.title,
          message: card.title.slice(0, 15) + '... 商品卡曝光量为0，建议补充图片或设置专享价',
          action: '去优化'
        });
      }
    });
  }

  // 检查4：整体点击率过低
  if (cardData.stats && cardData.stats.ctr && cardData.stats.ctr < 3) {
    warnings.push({
      type: 'low_overall_ctr',
      level: 'warning',
      message: '整体点击率 ' + cardData.stats.ctr + '% 偏低（建议 >4%），需优化主力商品卡标题和图片',
      action: '查看SEO建议'
    });
  }

  return {
    ok: issues.length === 0,
    issues,
    warnings,
    summary: {
      error_count: issues.length,
      warning_count: warnings.length,
      stats: cardData.stats || {}
    }
  };
}

function formatHealthReport(result) {
  const lines = [];
  lines.push('📊 获客卡健康检查报告');
  lines.push('曝光量: ' + (result.summary.stats.exposure || '-') + ' | 点击率: ' + (result.summary.stats.ctr || '-') + '% | 成交: ' + (result.summary.stats.orders || '-') + '单');
  lines.push('');
  if (result.issues.length > 0) {
    lines.push('🚨 需立即处理 (' + result.issues.length + '项):');
    result.issues.forEach(i => lines.push('  · ' + i.message));
    lines.push('');
  }
  if (result.warnings.length > 0) {
    lines.push('⚠️ 建议优化 (' + result.warnings.length + '项):');
    result.warnings.forEach(w => lines.push('  · ' + w.message));
  }
  if (result.issues.length === 0 && result.warnings.length === 0) {
    lines.push('✅ 一切正常，继续保持！');
  }
  return lines.join('\n');
}

module.exports = { runHealthCheck, formatHealthReport };
