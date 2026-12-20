function fmtMoney(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "缺失";
  return "¥" + n.toFixed(2);
}
function fmtPct(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "缺失";
  return (n >= 0 ? "+" : "") + n.toFixed(2) + "%";
}

function buildReport(trade, flow, products, coverage) {
  const dr = trade?.dateRange
    ? `${trade.dateRange.start} ～ ${trade.dateRange.end}`
    : (flow?.dateRange ? `${flow.dateRange.start} ～ ${flow.dateRange.end}` : "缺失");

  const verifyRate = (trade?.deal?.amount && trade?.verify?.amount) ? (trade.verify.amount / trade.deal.amount) : null;
  const refundRate = (trade?.deal?.amount && trade?.refund?.amount) ? (trade.refund.amount / trade.deal.amount) : null;

  const flowExpose = flow?.expose?.count ?? null;
  const flowVisit = flow?.visit?.count ?? null;
  const visitRate = (flowExpose && flowVisit) ? (flowVisit / flowExpose) : null;

  const topPay = [...products].sort((a,b)=>b.pay-a.pay).slice(0,5);
  const topRefund = [...products].sort((a,b)=>b.refund-a.refund).slice(0,5);

  const diagnoses = [];
  if (trade?.deal?.delta != null) {
    diagnoses.push({ title: "成交趋势", text: `成交金额环比 ${fmtPct(trade.deal.delta)}，优先判断是"流量变少"还是"转化变差"。` });
  }
  if (visitRate != null) {
    diagnoses.push({ title: "漏斗健康度", text: `访问/曝光 ${(visitRate*100).toFixed(2)}%，若偏低优先优化"标题封面卖点/落地页承接"。` });
  }
  if (refundRate != null) {
    diagnoses.push({ title: "退款风险", text: `退款率（金额） ${(refundRate*100).toFixed(2)}%，>10% 建议立即止血。` });
  }

  const actions = [
    { level: "P0", text: "先止血退款最高商品：规则/时段/预约/核销门槛/售后响应，形成整改闭环。" },
    { level: "P0", text: "锁定成交Top商品做主推矩阵：每个商品3条短视频模板 + 1场直播主推。" },
    { level: "P1", text: "门店承接SOP：核销话术 + 峰值排班 + 评价引导（不违规前提）。" },
    { level: "P2", text: "核销后私域：加企微/入群，二次到店券，提高复购。" }
  ];

  const report_json = {
    dateRange: dr,
    trade: trade ? {
      dealAmount: trade.deal.amount, dealDelta: trade.deal.delta,
      dealCert: trade.deal.cert, dealPeople: trade.deal.people,
      verifyAmount: trade.verify.amount, verifyDelta: trade.verify.delta,
      refundAmount: trade.refund.amount, refundDelta: trade.refund.delta,
      verifyRate, refundRate
    } : null,
    flow: flow ? {
      expose: flow.expose.count, exposeDelta: flow.expose.delta,
      visit: flow.visit.count, visitDelta: flow.visit.delta,
      sources: flow.sources, visitRate
    } : null,
    topProducts: topPay, topRefunds: topRefund,
    diagnoses, actions, coverage
  };

  const md = `# 全量经营复盘（DOM模式｜近7天）

> 统计时间：${dr}

## 1) 交易结果
| 指标 | 数值 | 较前7日 |
|---|---:|---:|
| 成交金额 | ${fmtMoney(trade?.deal?.amount)} | ${fmtPct(trade?.deal?.delta)} |
| 成交券数 | ${trade?.deal?.cert ?? "缺失"} | ${fmtPct(trade?.deal?.certDelta)} |
| 成交人数 | ${trade?.deal?.people ?? "缺失"} | ${fmtPct(trade?.deal?.peopleDelta)} |
| 核销金额 | ${fmtMoney(trade?.verify?.amount)} | ${fmtPct(trade?.verify?.delta)} |
| 退款金额 | ${fmtMoney(trade?.refund?.amount)} | ${fmtPct(trade?.refund?.delta)} |
| 核销率（金额） | ${verifyRate==null?"缺失":(verifyRate*100).toFixed(2)+"%"} | - |
| 退款率（金额） | ${refundRate==null?"缺失":(refundRate*100).toFixed(2)+"%"} | - |

## 2) 流量漏斗
| 指标 | 数值 | 较前7日 |
|---|---:|---:|
| 曝光次数 | ${flow?.expose?.count ?? "缺失"} | ${fmtPct(flow?.expose?.delta)} |
| 访问次数 | ${flow?.visit?.count ?? "缺失"} | ${fmtPct(flow?.visit?.delta)} |
| 访问/曝光 | ${visitRate==null?"缺失":(visitRate*100).toFixed(2)+"%"} | - |

## 3) 商品表现
### 成交 TOP5
${topPay.length ? topPay.map((p,i)=>`- ${i+1}. ${p.name}｜成交 ${fmtMoney(p.pay)}｜退款 ${fmtMoney(p.refund)}`).join("\n") : "缺失"}

### 退款 TOP5
${topRefund.length ? topRefund.map((p,i)=>`- ${i+1}. ${p.name}｜退款 ${fmtMoney(p.refund)}｜成交 ${fmtMoney(p.pay)}`).join("\n") : "暂无/缺失"}

## 4) 快速诊断
${diagnoses.length ? diagnoses.map(d=>`- **${d.title}**：${d.text}`).join("\n") : "- 缺失（数据不足）"}

## 5) 下周行动清单
${actions.map(a=>`- **${a.level}**：${a.text}`).join("\n")}

## 6) 覆盖度提示
- trade：${coverage.trade ? "✅" : "❌"}
- flow：${coverage.flow ? "✅" : "❌"}
- tables：${coverage.tables ? "✅" : "❌"}
`;

  return { report_md: md, report_json };
}

module.exports = { buildReport };
