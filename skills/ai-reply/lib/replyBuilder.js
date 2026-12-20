"use strict";

function parseReplies(text) {
  const lines = text.split("\n")
    .map(l => l.trim())
    .filter(l => l.length > 5 && l.length < 150);
  const candidates = lines.slice(0, 3);
  while (candidates.length < 3) candidates.push("感谢您的评价，期待下次光临！");
  return candidates;
}

function defaultPrompt() {
  return [
    "你是门店运营人员，负责回复顾客评价。",
    "",
    "硬性规则：",
    "1) 只输出纯中文自然语言，不要编号、不要引号。",
    "2) 每条回复20-50字，像真人写的。",
    "3) 不要提星级好评等字眼。",
    "4) 贴合顾客评价内容，不要泛泛而谈。",
    "5) 生成3条风格不同的回复：第1条真诚感谢，第2条轻松幽默，第3条走心专业。",
    "6) 禁止索要联系方式、引导删评、承诺赔偿。",
    "",
    "只输出三行文本，每行一条回复。"
  ].join("\n");
}

function buildSystemPrompt(template, storeName, kbText) {
  let prompt = template || defaultPrompt();
  if (storeName) prompt = "门店名：" + storeName + "\n\n" + prompt;
  if (kbText) prompt += "\n\n门店知识库参考：\n" + kbText;
  return prompt;
}

function buildUserMessage({ storeName, rating, content, platform }) {
  const p = platform === "meituan" ? "美团" : "抖音";
  return "平台：" + p + "\n门店：" + (storeName || "") + "\n评分：" + rating + "星\n评价内容：" + (content || "(无文字评价)");
}

module.exports = { parseReplies, buildSystemPrompt, buildUserMessage, defaultPrompt };
