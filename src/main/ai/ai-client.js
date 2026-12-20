/**
 * AI客户端 — 兼容 OpenAI API 格式的统一调用层
 * 支持任意 baseURL（OpenAI官方、Claude、国内代理、Ollama等）
 */
const https = require('https')
const http = require('http')
const { Logger } = require('../logger')

const logger = new Logger('ai-client')

class AiClient {
  /**
   * @param {Object} config
   * @param {string} config.baseUrl  - API地址，如 https://api.openai.com/v1
   * @param {string} config.apiKey   - API Key
   * @param {string} config.model    - 默认模型，如 gpt-4o
   * @param {number} [config.timeout=30000] - 超时毫秒
   */
  constructor(config = {}) {
    this.baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')
    this.apiKey  = config.apiKey  || ''
    this.model   = config.model   || 'gpt-4o-mini'
    this.timeout = config.timeout || 30000
  }

  /**
   * 聊天补全
   * @param {Object} opts
   * @param {Array}  opts.messages      - [{role, content}]
   * @param {string} [opts.systemPrompt] - 系统提示词
   * @param {string} [opts.model]        - 覆盖默认模型
   * @param {number} [opts.maxTokens]    - 最大输出 token
   * @param {number} [opts.temperature]  - 温度 0-2
   * @returns {Promise<{content, usage, model}>}
   */
  async chat({ messages, systemPrompt, model, maxTokens = 2048, temperature = 0.7 }) {
    const msgs = []
    if (systemPrompt) msgs.push({ role: 'system', content: systemPrompt })
    msgs.push(...messages)

    const body = JSON.stringify({
      model: model || this.model,
      messages: msgs,
      max_tokens: maxTokens,
      temperature,
    })

    logger.info(`AI请求: model=${model || this.model} messages=${msgs.length}`)
    const t0 = Date.now()

    const data = await this._post('/chat/completions', body)
    const content = data.choices?.[0]?.message?.content || ''
    const usage   = data.usage || {}
    const elapsed = Date.now() - t0

    logger.info(`AI响应: ${elapsed}ms prompt=${usage.prompt_tokens} completion=${usage.completion_tokens}`)
    return { content, usage, model: data.model }
  }

  /**
   * 测试连通性
   */
  async ping() {
    try {
      await this.chat({
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 5,
      })
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }

  // ===== 内部方法 =====

  _post(path, body) {
    return new Promise((resolve, reject) => {
      const url = new URL(this.baseUrl + path)
      const isHttps = url.protocol === 'https:'
      const lib = isHttps ? https : http

      const options = {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'Authorization': `Bearer ${this.apiKey}`,
        },
      }

      const req = lib.request(options, (res) => {
        let raw = ''
        res.on('data', d => raw += d)
        res.on('end', () => {
          try {
            const json = JSON.parse(raw)
            if (res.statusCode >= 400) {
              const msg = json.error?.message || json.message || raw
              reject(new Error(`API错误 ${res.statusCode}: ${msg}`))
            } else {
              resolve(json)
            }
          } catch (e) {
            reject(new Error(`响应解析失败: ${raw.slice(0, 200)}`))
          }
        })
      })

      req.setTimeout(this.timeout, () => {
        req.destroy()
        reject(new Error(`请求超时 (${this.timeout}ms)`))
      })

      req.on('error', reject)
      req.write(body)
      req.end()
    })
  }
}

module.exports = { AiClient }
