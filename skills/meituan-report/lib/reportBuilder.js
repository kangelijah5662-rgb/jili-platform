'use strict'

function fmtMoney(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '缺失'
  return '¥' + n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
function fmtPct(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '缺失'
  return (n >= 0 ? '+' : '') + n.toFixed(2) + '%'
}
function fmtNum(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '缺失'
  return n.toLocaleString()
}

function buildReport(trade, flow, review, coverage) {
  const dr = trade?.dateRange
    ? `${trade.dateRange.start} ～ ${trade.dateRange.end}`
    : (flow?.dateRange ? `${flow.dateRange.start} ～ ${flow.dateRange.end}` : '缺失')

  const refundRate = (trade?.dealAmount && trade?.refundAmount)
    ? trade.refundAmount / trade.dealAmount : null
  const convertRate = (flow?.expose && flow?.click)
    ? flow.click / flow.expose : null

  const diagnoses = []
  if (trade?.dealDelta != null)
    diagnoses.push({ title: '成交趋势', text: `成交金额环比 ${fmtPct(trade.dealDelta)}，判断是流量变少还是转化变差。` })
  if (convertRate != null)
    diagnoses.push({ title: '点击转化', text: `点击/曝光 ${(convertRate * 100).toFixed(2)}%，偏低优先优化主图和标题。` })
  if (refundRate != null)
    diagnoses.push({ title: '退款风险', text: `退款率 ${(refundRate * 100).toFixed(2)}%，>10% 建议立即排查原因。` })
  if (review?.avgScore != null)
    diagnoses.push({ title: '评价健康度', text: `平均评分 ${review.avgScore.toFixed(1)} 分，差评率需重点关注。` })

  const actions = [
    { level: 'P0', text: '优先处理差评：48小时内回复，降低差评权重影响。' },
    { level: 'P0', text: '成交Top商品主推：加大曝光资源，优化套餐封面和文案。' },
    { level: 'P1', text: '优化落地页承接：主图/描述与实际体验保持一致，降低退款率。' },
    { level: 'P1', text: '门店核销SOP：高峰期排班+核销话术+评价引导（不违规前提）。' },
    { level: 'P2', text: '核销后私域承接：加企微/入群，二次到店券，提高复购率。' }
  ]

  const report_json = {
    dateRange: dr, trade, flow, review, refundRate, convertRate, coverage
  }

  const md = `# 美团经营复盘（近7天）

> 统计时间：${dr}

## 1) 交易结果
| 指标 | 数值 | 较前7日 |
|---|---:|---:|
| 成交金额 | ${fmtMoney(trade?.dealAmount)} | ${fmtPct(trade?.dealDelta)} |
| 成交单数 | ${fmtNum(trade?.dealCount)} | ${fmtPct(trade?.dealCountDelta)} |
| 成交人数 | ${fmtNum(trade?.dealPeople)} | ${fmtPct(trade?.dealPeopleDelta)} |
| 退款金额 | ${fmtMoney(trade?.refundAmount)} | ${fmtPct(trade?.refundDelta)} |
| 退款率 | ${refundRate == null ? '缺失' : (refundRate * 100).toFixed(2) + '%'} | - |

## 2) 流量漏斗
| 指标 | 数值 | 较前7日 |
|---|---:|---:|
| 曝光次数 | ${fmtNum(flow?.expose)} | ${fmtPct(flow?.exposeDelta)} |
| 点击次数 | ${fmtNum(flow?.click)} | ${fmtPct(flow?.clickDelta)} |
| 点击/曝光 | ${convertRate == null ? '缺失' : (convertRate * 100).toFixed(2) + '%'} | - |
| 进店人数 | ${fmtNum(flow?.visit)} | ${fmtPct(flow?.visitDelta)} |

## 3) 评价概况
| 指标 | 数值 |
|---|---:|
| 平均评分 | ${review?.avgScore != null ? review.avgScore.toFixed(1) + ' 分' : '缺失'} |
| 新增评价 | ${fmtNum(review?.total)} |
| 好评数 | ${fmtNum(review?.good)} |
| 差评数 | ${fmtNum(review?.bad)} |

## 4) 快速诊断
${diagnoses.length ? diagnoses.map(d => `- **${d.title}**：${d.text}`).join('\n') : '- 数据不足，无法诊断'}

## 5) 下周行动清单
${actions.map(a => `- **${a.level}**：${a.text}`).join('\n')}

## 6) 覆盖度
- trade：${coverage.trade ? '✅' : '❌'}
- flow：${coverage.flow ? '✅' : '❌'}
- review：${coverage.review ? '✅' : '❌'}
`

  return { report_md: md, report_json }
}

module.exports = { buildReport }
