// ========== 美团客服自动回复 - 注入脚本 v2（积力版）==========
// 适配 g.dianping.com 经营宝聊天页面
// 改造：移除JSONP/Token，直接调积力底盘 ai:chat API
(function() {
  'use strict';
  if(window.__mt_cs_injected){
    console.log('✅ 美团AI客服已注入');
    return;
  }
  window.__mt_cs_injected = true;

  var CONFIG = {
    enabled: true,
    replyDelay: [2000, 5000],
    checkInterval: 3000
  };
  
  var STATE = {
    repliedMessages: new Set(),
    processing: false,
    replyCount: 0,
    logs: []
  };

  // ===== 工具函数 =====
  function log(msg, type){
    type = type || 'info';
    var ts = new Date().toLocaleTimeString();
    STATE.logs.push({ts: ts, msg: msg, type: type});
    if(STATE.logs.length > 100) STATE.logs.shift();
    console.log('[美团AI客服][' + type + '] ' + msg);
  }
  
  function sleep(ms){
    return new Promise(function(r){setTimeout(r, ms);});
  }
  
  function randomDelay(){
    return CONFIG.replyDelay[0] + Math.random() * (CONFIG.replyDelay[1] - CONFIG.replyDelay[0]);
  }

  // ===== JSONP 请求（绕 CORS）=====
  function jsonpRequest(url, cb){
    var cbName = "__mt_cs_" + Date.now() + "_" + Math.floor(Math.random() * 9999);
    window[cbName] = function(d){
      delete window[cbName];
      try{document.head.removeChild(s);}catch(e){}
      cb(d);
    };
    var s = document.createElement("script");
    s.src = url + "&callback=" + cbName;
    s.onerror = function(){
      delete window[cbName];
      try{document.head.removeChild(s);}catch(e){}
      cb({ok: false, error: "网络错误"});
    };
    document.head.appendChild(s);
  }

  // ===== 获取当前会话信息 =====
  function getCurrentSession(){
    // 顶部顾客名称
    var nameEl = document.querySelector('[class*="user-name"]');
    if(!nameEl){
      // 尝试其他选择器
      var headerEls = document.querySelectorAll('div');
      for(var i = 0; i < headerEls.length; i++){
        var text = headerEls[i].textContent;
        if(text && text.length < 50 && text.indexOf('来源') === -1){
          nameEl = headerEls[i];
          break;
        }
      }
    }
    
    var customerName = nameEl ? nameEl.textContent.trim() : '未知顾客';
    return {
      customerName: customerName,
      sessionId: customerName // 用顾客名作为会话ID
    };
  }

  // ===== 获取最新消息 =====
  function getLatestMessage(){
    // 聊天记录区域
    var messageArea = document.querySelector('[class*="message-list"]') || 
                      document.querySelector('[class*="chat-content"]');
    
    if(!messageArea){
      // 尝试找到包含消息的容器
      var containers = document.querySelectorAll('div');
      for(var i = 0; i < containers.length; i++){
        if(containers[i].textContent.indexOf('昨天') !== -1 || 
           containers[i].textContent.indexOf('今天') !== -1){
          messageArea = containers[i];
          break;
        }
      }
    }
    
    if(!messageArea) return null;
    
    // 获取所有消息气泡
    var messages = messageArea.querySelectorAll('[class*="message"]');
    if(messages.length === 0) return null;
    
    // 从后往前找最新的顾客消息（不是商家发的）
    for(var i = messages.length - 1; i >= 0; i--){
      var msg = messages[i];
      var text = msg.textContent.trim();
      
      // 跳过空消息、系统消息、商家消息
      if(!text || text.indexOf('撤回') !== -1) continue;
      
      // 判断是否是顾客消息（通常在左侧或有特定class）
      var isCustomer = msg.className.indexOf('left') !== -1 || 
                       msg.className.indexOf('customer') !== -1 ||
                       !msg.className.match(/right|merchant|shop/);
      
      if(isCustomer){
        return {
          text: text,
          messageId: text + '_' + Date.now() // 简单的消息ID
        };
      }
    }
    
    return null;
  }

  // ===== 发送回复 =====
  function sendReply(replyText){
    // 找到输入框
    var input = document.querySelector('textarea[placeholder*="请输入"]') ||
                document.querySelector('textarea') ||
                document.querySelector('input[type="text"]');
    
    if(!input){
      log('未找到输入框', 'error');
      return false;
    }
    
    // 填入回复
    input.value = replyText;
    input.dispatchEvent(new Event('input', {bubbles: true}));
    
    // 找到发送按钮
    var sendBtn = document.querySelector('button[class*="send"]') ||
                  Array.from(document.querySelectorAll('button')).find(function(btn){
                    return btn.textContent.indexOf('发送') !== -1;
                  });
    
    if(!sendBtn){
      log('未找到发送按钮', 'error');
      return false;
    }
    
    // 点击发送
    setTimeout(function(){
      sendBtn.click();
      log('✅ 已发送回复: ' + replyText.substring(0, 20) + '...', 'success');
    }, 500);
    
    return true;
  }

  // ===== 处理消息 =====
  async function processMessage(){
    if(STATE.processing || !CONFIG.enabled) return;
    STATE.processing = true;
    
    try{
      var session = getCurrentSession();
      var latestMsg = getLatestMessage();
      
      if(!latestMsg){
        STATE.processing = false;
        return;
      }
      
      // 检查是否已回复
      if(STATE.repliedMessages.has(latestMsg.messageId)){
        STATE.processing = false;
        return;
      }
      
      log('📩 收到新消息: ' + latestMsg.text.substring(0, 30) + '...', 'info');
      
      // 调用积力底盘 ai:chat 生成回复
      if(typeof window.__jili_ai_chat !== 'function'){
        log('❌ 积力底盘未就绪', 'error');
        STATE.processing = false;
        return;
      }
      var prompt = '你是专业客服，请针对以下顾客消息生成简洁友好的回复（100字以内）。\n'
        + '【顾客】' + session.customerName + '\n'
        + '【消息】' + latestMsg.text.slice(0, 300);
      window.__jili_ai_chat([{role:'user', content: prompt}])
        .then(function(reply){
          var replyText = typeof reply === 'string' ? reply : (reply && reply.content) ? reply.content : null;
          if(replyText){
            var delay = randomDelay();
            log('⏳ ' + Math.round(delay/1000) + '秒后发送回复...', 'info');
            setTimeout(function(){
              if(sendReply(replyText)){
                STATE.repliedMessages.add(latestMsg.messageId);
                STATE.replyCount++;
                log('✅ 回复成功 (总计: ' + STATE.replyCount + ')', 'success');
              }
              STATE.processing = false;
            }, delay);
          } else {
            log('❌ AI回复为空', 'error');
            STATE.processing = false;
          }
        })
        .catch(function(e){
          log('❌ 生成回复失败: ' + e.message, 'error');
          STATE.processing = false;
        });
      
    }catch(e){
      log('❌ 处理消息出错: ' + e.message, 'error');
      STATE.processing = false;
    }
  }

  // ===== 定时检查 =====
  function startMonitoring(){
    log('🚀 美团AI客服已启动', 'success');
    
    setInterval(function(){
      if(CONFIG.enabled){
        processMessage();
      }
    }, CONFIG.checkInterval);
  }

  // ===== 创建控制面板 =====
  function createPanel(){
    var panel = document.createElement('div');
    panel.id = 'mt-cs-panel';
    panel.style.cssText = 'position:fixed;top:10px;right:10px;background:rgba(0,0,0,0.8);color:#fff;padding:10px;border-radius:8px;z-index:99999;font-size:12px;min-width:200px;';
    panel.innerHTML = '<div style="font-weight:bold;margin-bottom:5px;">🤖 美团AI客服</div>' +
                      '<div>状态: <span id="mt-cs-status" style="color:#4f8cff;">运行中</span></div>' +
                      '<div>已回复: <span id="mt-cs-count">0</span> 条</div>' +
                      '<button id="mt-cs-toggle" style="margin-top:5px;padding:5px 10px;cursor:pointer;">暂停</button>';
    document.body.appendChild(panel);
    
    // 切换开关
    document.getElementById('mt-cs-toggle').onclick = function(){
      CONFIG.enabled = !CONFIG.enabled;
      document.getElementById('mt-cs-status').textContent = CONFIG.enabled ? '运行中' : '已暂停';
      document.getElementById('mt-cs-status').style.color = CONFIG.enabled ? '#4f8cff' : '#999';
      this.textContent = CONFIG.enabled ? '暂停' : '启动';
      log(CONFIG.enabled ? '▶️ 已启动' : '⏸️ 已暂停', 'info');
    };
    
    // 更新计数
    setInterval(function(){
      document.getElementById('mt-cs-count').textContent = STATE.replyCount;
    }, 1000);
  }

  // ===== 初始化 =====
  function init(){
    createPanel();
    startMonitoring();
  }

  // 延迟启动，等待页面加载完成
  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', init);
  }else{
    setTimeout(init, 1000);
  }

  // 暴露全局接口
  window.__MT_CS = {
    CONFIG: CONFIG,
    STATE: STATE,
    startMonitoring: startMonitoring,
    processMessage: processMessage
  };

})();
