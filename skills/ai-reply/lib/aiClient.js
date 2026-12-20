'use strict'

/**
 * AI客户端 - 支持多模型，主模型失败自动降级备用
 */
const https = require('https')
const http = require('http')

/**
 * 发送 HTTP POST 请求（不依赖 axios，避免额外依赖）
 */
function httpPost(baseUrl, path, body, apiKey, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body)
    const url = new URL(path, baseUrl)
    const lib = url.protocol === 'https:' ? https : http
    const req = lib.request(
      {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          Authorization: `Bearer ${apiKey}`
        },
        timeout: timeoutMs
      },
      res => {
        let data = ''
        res.on('data', chunk => (data += chunk))
        res.on('end', () => {
          try { resolve({ status: res.statusCode, body: JSON.parse(data) }) }
          catch (e) { reject(new Error('JSON解析失败: ' + data.slice(0, 200))) }
        })
      }
    )
    req.on('error', reject)
    req.on('timeout', () => { req.destroy(); reject(new Error('请求超时')) })
    req.write(payload)
    req.end()
  })
}

/**
 * 调用 OpenAI 兼容接口
 */
async function callLLM({ baseUrl, apiKey, model, messages, temperature = 0.8, maxTokens = 400 }) {
  const res = await httpPost(
    baseUrl,
    '/v1/chat/completions',
    { model, messages, temperature, max_tokens: maxTokens },
    apiKey
  )
  if (res.status !== 200) throw new Error(`HTTP ${res.status}: ${JSON.stringify(res.body).slice(0, 200)}`)
  const text = res.body?.choices?.[0]?.message?.content || ''
  if (!text) throw new Error('模型返回内容为空')
  return text.trim()
}

module.exports = { callLLM }
