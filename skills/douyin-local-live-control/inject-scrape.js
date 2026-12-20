(function () {
  if (window.__jili_collect_live_questions) return

  function unique(items) {
    return Array.from(new Set(items.map(item => item.trim()).filter(Boolean)))
  }

  function looksLikeQuestion(text) {
    if (!text) return false
    if (text.length < 4 || text.length > 80) return false
    if (/[?？]$/.test(text)) return true
    return /(能不能|可以吗|怎么|几点|在哪|停车|预约|周末|团购|套餐|地址|营业时间|使用规则)/.test(text)
  }

  window.__jili_collect_live_questions = function () {
    const nodes = Array.from(document.querySelectorAll('div, span, p, li'))
    const texts = nodes
      .map(node => (node.innerText || '').trim())
      .filter(looksLikeQuestion)
      .map(text => text.replace(/\s+/g, ' ').trim())

    return unique(texts).slice(0, 30)
  }
})()
