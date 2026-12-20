"use strict";

// 注入抖音来客获客卡页面，抓取商品卡数据
const CARD_MGMT_URL = 'https://life.douyin.com/p/liteapp/life_creation/card_management';
const GOODS_LIST_URL = 'https://life.douyin.com/p/goods-list';

/**
 * 抓取获客卡页面数据
 * @param {object} browserCtx - { invoke } from ipc
 * @param {string} groupid
 * @returns {object} { stats, suggestions, cards }
 */
async function scrapeCardManagement(browserCtx, groupid) {
  const url = `${CARD_MGMT_URL}?groupid=${groupid}`;

  // 导航到获客卡页面
  await browserCtx.navigate(url);
  await sleep(2000);

  const result = await browserCtx.evaluate(`() => {
    const body = document.body.innerText;

    // 解析顶部统计数据
    const stats = {};
    const expMatch = body.match(/曝光量[\\s\\S]{0,20}?([\\d,\\.]+万?)/m);
    const ctrMatch = body.match(/点击率[\\s\\S]{0,10}?([\\d\\.]+)%/m);
    const orderMatch = body.match(/成交订单[\\s\\S]{0,10}?([\\d,]+)/m);
    const amountMatch = body.match(/成交金额[\\(元\\)]*[\\s\\S]{0,10}?([\\d,\\.]+)/m);
    if (expMatch) stats.exposure = expMatch[1];
    if (ctrMatch) stats.ctr = parseFloat(ctrMatch[1]);
    if (orderMatch) stats.orders = parseInt(orderMatch[1].replace(/,/g,''));
    if (amountMatch) stats.amount = parseFloat(amountMatch[1].replace(/,/g,''));

    // 解析经营建议
    const suggestions = [];
    const rows = Array.from(document.querySelectorAll('table tbody tr'));
    rows.forEach(row => {
      const cols = row.querySelectorAll('td');
      if (cols.length < 2) return;
      const name = cols[0]?.innerText?.trim();
      const suggestion = row.innerText?.match(/建议([^\\n]+)/)?.[1]?.trim();
      const id = name?.match(/ID[：:](\\S+)/)?.[1];
      const price = row.innerText?.match(/[¥￥]([\\d\\.]+)/)?.[1];
      const stock = row.innerText?.match(/库存[^\\d]*(\\d+)/)?.[1];
      const op = row.querySelector('button, a')?.innerText?.trim();
      if (name && name.length > 3) {
        suggestions.push({ name: name.split('\\n')[0], id, price, stock: stock ? parseInt(stock) : null, suggestion, op });
      }
    });

    // 解析商品卡列表
    const cards = [];
    const cardEls = Array.from(document.querySelectorAll('[class*=card], [class*=product], [class*=item]'));
    cardEls.forEach(el => {
      const title = el.querySelector('[class*=title], [class*=name]')?.innerText?.trim();
      const exp = el.innerText?.match(/曝光量([\\d,]+)/)?.[1];
      const amount = el.innerText?.match(/成交金额([\\d\\.]+)/)?.[1];
      const orders = el.innerText?.match(/成交订单([\\d]+)/)?.[1];
      if (title && title.length > 3 && exp) {
        cards.push({
          title,
          exposure: parseInt((exp||\'0\').replace(/,/g,\'\')),
          amount: parseFloat(amount||0),
          orders: parseInt(orders||0)
        });
      }
    });

    return JSON.stringify({ stats, suggestions, cards });
  }`);

  try {
    return JSON.parse(result);
  } catch(e) {
    return { stats: {}, suggestions: [], cards: [] };
  }
}

/**
 * 抓取团购商品列表（含平台优化建议）
 */
async function scrapeGoodsList(browserCtx, groupid) {
  const url = `${GOODS_LIST_URL}?groupid=${groupid}&industry=tobias`;
  await browserCtx.navigate(url);
  await sleep(2000);

  const result = await browserCtx.evaluate(`() => {
    const rows = Array.from(document.querySelectorAll('table tbody tr'));
    return JSON.stringify(rows.map(row => {
      const text = row.innerText.trim();
      const name = row.querySelector('[class*=title], [class*=name]')?.innerText?.trim() || text.split(\'|\')[0].split(\'\\n\')[0].trim();
      const idMatch = text.match(/ID[：:](\\S+)/);
      const priceMatch = text.match(/[¥￥]([\\d\\.]+)/);
      const soldMatch = text.match(/已售[^\\d]*(\\d+)/) || text.match(/(\\d{3,})(?=[^\\d])/);
      const suggestion = text.match(/建议([^\\n去]{4,40})/)?.[1]?.trim();
      return {
        name: name?.slice(0,60),
        id: idMatch?.[1],
        price: priceMatch ? parseFloat(priceMatch[1]) : null,
        sold: soldMatch ? parseInt(soldMatch[1]) : 0,
        suggestion: suggestion || null
      };
    }).filter(r => r.name && r.name.length > 3));
  }`);

  try { return JSON.parse(result); }
  catch(e) { return []; }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { scrapeCardManagement, scrapeGoodsList };