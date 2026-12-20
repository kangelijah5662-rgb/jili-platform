"use strict";

/**
 * 通过浏览器自动填写商品新标题
 * 依赖 chrome-relay profile 已连接抖音来客后台
 */

const EDIT_URL_TPL = (groupid, goodsId) =>
  `https://life.douyin.com/p/product/groupon/edit?groupid=${groupid}&goods_id=${goodsId}`;

/**
 * 在商品编辑页填写新标题
 * @param {object} browserCtx - { navigate, evaluate, waitFor }
 * @param {string} groupid
 * @param {string} goodsId
 * @param {string} newTitle
 * @returns {{ ok: boolean, message: string }}
 */
async function applyTitle(browserCtx, groupid, goodsId, newTitle) {
  if (!newTitle || newTitle.length < 5) {
    return { ok: false, message: '新标题太短，拒绝写入' };
  }
  if (newTitle.length > 40) {
    return { ok: false, message: `新标题超过40字(${newTitle.length}字)，请精简后再提交` };
  }

  const url = EDIT_URL_TPL(groupid, goodsId);
  await browserCtx.navigate(url);
  await sleep(2500);

  // 找到标题输入框并填写
  const result = await browserCtx.evaluate(`(newTitle) => {
    // 尝试多种选择器
    const selectors = [
      'input[placeholder*="标题"]',
      'input[placeholder*="商品名"]',
      'textarea[placeholder*="标题"]',
      '[class*="title"] input',
      '[class*="name"] input'
    ];
    let input = null;
    for (const sel of selectors) {
      input = document.querySelector(sel);
      if (input) break;
    }
    if (!input) return JSON.stringify({ ok: false, message: '未找到标题输入框' });

    // 清空并填写
    input.focus();
    input.select();
    document.execCommand('selectAll');
    document.execCommand('delete');
    input.value = newTitle;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return JSON.stringify({ ok: true, message: '标题已填写，请确认后手动提交' });
  }`, newTitle);

  try {
    return JSON.parse(result);
  } catch(e) {
    return { ok: false, message: '解析结果失败: ' + e.message };
  }
}

/**
 * 截图当前编辑页面，返回截图路径（用于确认）
 */
async function screenshotEditPage(browserCtx) {
  return await browserCtx.screenshot();
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { applyTitle, screenshotEditPage };