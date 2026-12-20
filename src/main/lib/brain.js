'use strict'

/**
 * 积力大脑（借鉴 Claude Code 核心逻辑）
 * 功能：任务拆解、Todo管理、逻辑推演、自测自修、多重意图识别
 */

const { storage } = require('../storage')
const { Logger } = require('../logger')
const logger = new Logger('brain')

class JiliBrain {
  constructor(ctx) {
    this.ctx = ctx
    this.initSchema()
  }

  initSchema() {
    // 任务看板表：借鉴 Claude Code 的 Todo 驱动流
    storage.run(`
      CREATE TABLE IF NOT EXISTS brain_tasks (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id   TEXT NOT NULL DEFAULT 'default',
        skill_id    TEXT NOT NULL,
        goal        TEXT NOT NULL,
        todos       TEXT NOT NULL, -- JSON: [{task, status: pending|in_progress|done}]
        current_step INTEGER DEFAULT 0,
        status      TEXT DEFAULT 'active', -- active|completed|failed
        created_at  INTEGER DEFAULT (strftime('%s','now'))
      )
    `)
  }

  /**
   * 意图深度分析 (借鉴 Claude Code Reasoning)
   * 不直接回复，先进行多维度分析
   */
  async analyzeIntent(input, context = {}) {
    const messages = [
      { 
        role: 'system', 
        content: `你是一个冷静、严谨的 AI 架构师。\n\
分析用户的输入，提取核心意图、前置依赖、潜在风险、以及最佳执行路径。\n\
输出 JSON 格式：{ "intent": string, "confidence": float, "subtasks": string[], "constraints": string[] }` 
      },
      { role: 'user', content: `输入内容：${input}\n上下文：${JSON.stringify(context)}` }
    ]

    try {
      // 调用底盘 AI 接口
      const result = await this.ctx.ai.chat(messages)
      return JSON.parse(result.content)
    } catch (e) {
      logger.error('Intent analysis failed', e.message)
      return { intent: 'fallback', confidence: 0, subtasks: [], constraints: [] }
    }
  }

  /**
   * 任务拆解与初始化
   */
  async planTask(skillId, goal, tenantId = 'default') {
    const analysis = await this.analyzeIntent(goal, { skillId })
    const todos = analysis.subtasks.map(t => ({ task: t, status: 'pending' }))
    
    const result = storage.run(
      `INSERT INTO brain_tasks (tenant_id, skill_id, goal, todos) VALUES (?, ?, ?, ?)`,
      tenantId, skillId, goal, JSON.stringify(todos)
    )
    return { id: result.lastInsertRowId, todos }
  }

  /**
   * 自动闭环逻辑 (借鉴 Claude Code Verification Loop)
   * 完成任务后，先自检，发现不匹配则自动修复
   */
  async verifyAndRepair(taskResult, originalGoal) {
    const verifyPrompt = `目标：${originalGoal}\n执行结果：${JSON.stringify(taskResult)}\n\
判断结果是否完全符合目标。如果不符合，指出差异点并给出修复代码/指令。\n\
输出 JSON: { "pass": boolean, "diff": string, "repair_suggestion": string }` 
    
    const res = await this.ctx.ai.chat([{ role: 'user', content: verifyPrompt }])
    const audit = JSON.parse(res.content)

    if (!audit.pass) {
      logger.warn('Verification failed, attempting repair...', audit.diff)
      return { status: 'repairing', ...audit }
    }
    return { status: 'success' }
  }

  /**
   * 核心哲学：Grep-First (借鉴 Claude Code Search Strategy)
   * 在大数据量采集和检索时，优先使用正则定位而不是模糊匹配
   */
  smartSearch(content, patterns) {
    for (const p of patterns) {
      const regex = new RegExp(p, 'i')
      const match = content.match(regex)
      if (match) return match
    }
    return null
  }
}

module.exports = { JiliBrain }
