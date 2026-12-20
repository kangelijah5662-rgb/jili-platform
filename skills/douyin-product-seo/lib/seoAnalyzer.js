"use strict";

// 抖音本地生活商品卡 SEO 评分算法
// 满分100分，<60分触发优化建议

const HOT_SCENE_WORDS = [
  'livehouse', '酒吧', '夜场', '微醺', '嗨玩', '派对', '卡座', '散台',
  '到店', '畅享', '专享', '福利', '特惠', '限时', '新品', '爆款',
  '夜店', '蹦迪', '开桌', '嗨', '狂欢'
];

const BAD_PATTERNS = [
  /\d+:\d+之前/, /\d+:\d+后/, /核销时间/, /仅限.*使用/, /不可用/,
  /春节可用/, /节假日/, /周[一二三四五六日天].*可用/
];

/**
 * 评分单个商品标题
 * @param {string} title
 * @returns {{ score: number, issues: string[], tips: string[] }}
 */
function scoreTitle(title) {
  if (!title) return { score: 0, issues: ['标题为空'], tips: [] };

  let score = 100;
  const issues = [];
  const tips = [];

  // 1. 长度检查（最优18-30字）
  const len = title.length;
  if (len < 10) {
    score -= 20;
    issues.push(`标题过短(${len}字)，建议18-30字`);
    tips.push('增加场景描述和商品特色');
  } else if (len > 35) {
    score -= 15;
    issues.push(`标题过长(${len}字)，超出30字部分截断显示`);
    tips.push('精简运营信息，核销时间放详情页');
  }

  // 2. 含有核销/限制信息（严重扣分）
  BAD_PATTERNS.forEach(pattern => {
    if (pattern.test(title)) {
      score -= 20;
      issues.push('标题含运营限制信息，影响首次印象');
      tips.push('把核销时间/使用限制移到商品详情页');
    }
  });

  // 3. 场景词检查
  const hasScene = HOT_SCENE_WORDS.some(w => title.includes(w));
  if (!hasScene) {
    score -= 15;
    issues.push('缺少场景词');
    tips.push('加入：livehouse/夜场/微醺/卡座/散台 等场景词');
  }

  // 4. 数量/规格清晰度
  const hasQty = /\d+[瓶支杯份桶]/.test(title) || /桶|套|份/.test(title);
  if (!hasQty) {
    score -= 10;
    issues.push('数量/规格不明确');
    tips.push('在标题中明确数量，如"12瓶百威"');
  }

  // 5. 价值感词汇
  const hasValue = /福利|特惠|专享|优惠|折|限|爆/.test(title);
  if (!hasValue) {
    score -= 5;
    tips.push('加入价值感词：福利/特惠/专享');
  }

  // 6. 品牌词（加分）
  const hasBrand = /百威|美国动力|科罗娜|野格|布鲁|动力火车|洋酒/.test(title);
  if (hasBrand) {
    score = Math.min(100, score + 5);
  }

  return {
    score: Math.max(0, score),
    issues: [...new Set(issues)],
    tips: [...new Set(tips)]
  };
}

/**
 * 批量分析商品列表，返回需要优化的商品（按优先级排序）
 * @param {Array} products - [{ name, id, sold, price }]
 * @returns {Array} 需优化列表
 */
function analyzeProducts(products) {
  return products
    .map(p => ({
      ...p,
      analysis: scoreTitle(p.name)
    }))
    .filter(p => p.analysis.score < 90 || p.analysis.issues.length > 0)
    .sort((a, b) => {
      // 优先级：销量高但评分低的（最有优化价值）
      const scoreA = (b.sold || 0) * 0.01 - a.analysis.score;
      const scoreB = (a.sold || 0) * 0.01 - b.analysis.score;
      return scoreA - scoreB;
    });
}

module.exports = { scoreTitle, analyzeProducts };