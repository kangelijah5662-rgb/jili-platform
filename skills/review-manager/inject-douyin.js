// ========== AI 客服自动回复 - 注入脚本 v4（积力版）==========
// 适配 life.douyin.com 消息页面 + 私信页面
// 改造：移除JSONP/Token，直接调积力底盘 ai:chat API
(function() {
  'use strict';
  if(window.__dy_cs_injected){window.__dy_cs_float&&(window.__dy_cs_float.style.background="#4f8cff",window.__dy_cs_float.textContent="\u2705 AI\u5ba2\u670d\u5df2\u6ce8\u5165");return;}
  window.__dy_cs_injected=true;

  var CONFIG={
    enabled:true,
    replyDelay:[2000,5000],
    pageType:'auto'
  };
  var STATE={
    repliedSessions:new Set(),
    processing:false,
    replyCount:0,
    sessionCount:0,
    logs:[],
    currentAccount:''
  };

  // ===== 工具函数 =====
  function log(msg,type){
    type=type||'info';
    var ts=new Date().toLocaleTimeString();
    STATE.logs.push({ts:ts,msg:msg,type:type});
    if(STATE.logs.length>100)STATE.logs.shift();
    console.log('[AI\u5ba2\u670d]['+type+'] '+msg);
    updatePanel();
  }
  function sleep(ms){return new Promise(function(r){setTimeout(r,ms);});}
  function randomDelay(){return CONFIG.replyDelay[0]+Math.random()*(CONFIG.replyDelay[1]-CONFIG.replyDelay[0]);}

  // ===== JSONP 请求（绕 CORS）=====
  function jsonpRequest(url,cb){
    var cbName="__dy_cs_"+Date.now()+"_"+Math.floor(Math.random()*9999);
    window[cbName]=function(d){delete window[cbName];try{document.head.removeChild(s);}catch(e){}cb(d);};
    var s=document.createElement("script");
    s.src=url+"&callback="+cbName;
    s.onerror=function(){delete window[cbName];try{document.head.removeChild(s);}catch(e){}cb({ok:false,error:"\u7f51\u7edc\u9519\u8bef"});};
    document.head.appendChild(s);
  }

  // ===== form+iframe 上报（绕 CORS）=====
  var _csFrame;
  function getFrame(){
    if(!_csFrame){_csFrame=document.createElement("iframe");_csFrame.name="dy_cs_frame_"+Date.now();_csFrame.style.cssText="display:none;";document.body.appendChild(_csFrame);}
    return _csFrame;
  }
  function postViaForm(url,payload){
    var frame=getFrame();
    var form=document.createElement("form");
    form.method="POST";form.action=url;form.target=frame.name;form.style.display="none";
    var input=document.createElement("input");
    input.type="hidden";input.name="payload";input.value=JSON.stringify(payload);
    form.appendChild(input);document.body.appendChild(form);
    form.submit();
    setTimeout(function(){try{document.body.removeChild(form);}catch(e){}},5000);
  }

  // ===== 检测页面类型 =====
  function detectPageType(){
    var url=location.href;
    // 消息页面（在线咨询）：左侧有"当前咨询"
    if(document.querySelector('[class*="当前咨询"]')||document.body.innerText.indexOf("\u5f53\u524d\u54a8\u8be2")!==-1&&document.body.innerText.indexOf("\u5386\u53f2\u54a8\u8be2")!==-1) return 'message';
    // 私信页面
    if(url.indexOf("private_message")!==-1||document.body.innerText.indexOf("\u79c1\u4fe1\u7ba1\u7406")!==-1) return 'private';
    return 'message';
  }

  // ===== 获取当前账号 =====
  function getCurrentAccount(){
    var selectors=['[class*=AwemeSelect] [class*=value]','[class*=AwemeSelect] input','[class*=accountName]'];
    for(var i=0;i<selectors.length;i++){
      var el=document.querySelector(selectors[i]);
      if(el){var t=(el.value||el.innerText||'').trim();if(t){STATE.currentAccount=t;return t;}}
    }
    // 尝试从页面文字提取
    var header=document.querySelector('[class*=header]');
    if(header){var m=(header.innerText||'').match(/当前抖音号\s*(.+)/);if(m)STATE.currentAccount=m[1].trim();}
    return STATE.currentAccount;
  }

  // ===== 会话列表 =====
  function getSessionItems(){
    // 消息页面
    var items=document.querySelectorAll('.contactCard-NdfsWo, [class*=contactCard], [class*=ConversationItem]');
    if(items.length===0){
      // 私信页面
      items=document.querySelectorAll('[class*=ConversationItem-index-module__box], [class*=session-item], [class*=chat-item]');
    }
    return Array.from(items);
  }

  function isSystemSession(item){
    var text=item.innerText||'';
    return text.indexOf("\u9884\u8b66\u901a\u77e5")!==-1||text.indexOf("\u7cfb\u7edf\u901a\u77e5")!==-1||text.indexOf("\u5e73\u53f0\u901a\u77e5")!==-1;
  }

  function getSessionName(item){
    var nameEl=item.querySelector('[class*=name], [class*=nick], [class*=title]');
    return nameEl?(nameEl.innerText||'').trim():'';
  }

  function getSessionId(item){return 'sess_'+getSessionName(item);}

  function hasUnread(item){
    // 检查未读标记
    var badge=item.querySelector('[class*=badge], [class*=unread], [class*=dot]');
    if(badge){
      var text=(badge.innerText||'').trim();
      if(text&&parseInt(text)>0)return true;
      if(badge.offsetWidth>0&&badge.offsetHeight>0)return true;
    }
    return false;
  }

  // ===== 聊天消息读取 =====
  function getMessages(){
    var msgs=[];
    // 尝试多种选择器
    var containers=document.querySelectorAll('[class*=MessageItem], [class*=message-item], [class*=msg-item], [class*=chat-message]');
    if(containers.length===0){
      // 更宽泛
      containers=document.querySelectorAll('[class*=message]');
    }
    containers.forEach(function(el){
      var cls=el.className||'';
      if(cls.indexOf('date')!==-1||cls.indexOf('time')!==-1||cls.indexOf('system')!==-1)return;
      var textEl=el.querySelector('[class*=text], [class*=content], [class*=TextMessage]');
      var text=textEl?(textEl.innerText||'').trim():(el.innerText||'').trim();
      if(!text||text.length<2)return;
      var isReceive=cls.indexOf('receive')!==-1||cls.indexOf('left')!==-1||cls.indexOf('other')!==-1;
      var isSend=cls.indexOf('send')!==-1||cls.indexOf('right')!==-1||cls.indexOf('self')!==-1;
      if(!isReceive&&!isSend)return;
      msgs.push({text:text,isCustomer:isReceive,isSelf:isSend});
    });
    return msgs;
  }

  function getLastCustomerMessage(){
    var msgs=getMessages();
    for(var i=msgs.length-1;i>=0;i--){
      if(msgs[i].isCustomer)return msgs[i].text;
    }
    return null;
  }

  function isLastMessageFromSelf(){
    var msgs=getMessages();
    if(msgs.length===0)return false;
    return msgs[msgs.length-1].isSelf;
  }

  function getRecentContext(n){
    n=n||5;
    var msgs=getMessages();
    return msgs.slice(-n).map(function(m){
      return (m.isCustomer?'\u5ba2\u4eba':'\u5ba2\u670d')+'\uff1a'+m.text;
    }).join('\n');
  }

  // ===== React 兼容输入 =====
  function setNativeValue(el,value){
    try{
      if(el.tagName==='TEXTAREA'){
        var setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,"value").set;
        setter.call(el,value);
      }else{
        // contenteditable
        el.innerHTML=value;
        el.textContent=value;
      }
    }catch(e){el.value=value;}
    el.dispatchEvent(new Event("input",{bubbles:true}));
    el.dispatchEvent(new Event("change",{bubbles:true}));
    el.focus();
  }

  // ===== 发送消息 =====
  function sendMessage(text){
    return new Promise(function(resolve){
      // 找输入框
      var input=document.querySelector('textarea.byted-text, textarea[class*=byted], [contenteditable=true][class*=input], [contenteditable=true][class*=editor], textarea[class*=input]');
      if(!input){
        // 更宽泛
        input=document.querySelector('textarea, [contenteditable=true]');
      }
      if(!input){log('\u627e\u4e0d\u5230\u8f93\u5165\u6846','error');resolve(false);return;}

      input.focus();
      setTimeout(function(){
        setNativeValue(input,text);
        setTimeout(function(){
          // 尝试点击发送按钮
          var sendBtn=document.querySelector('[class*=send-btn], button[class*=send], [class*=submit]');
          if(sendBtn){
            sendBtn.click();
          }else{
            // Enter 发送
            input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
            input.dispatchEvent(new KeyboardEvent('keypress',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
            input.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));
          }
          log('\u5df2\u53d1\u9001: '+text.substring(0,40)+(text.length>40?'...':''),'success');
          STATE.replyCount++;
          updatePanel();
          resolve(true);
        },300);
      },200);
    });
  }

  // ===== AI 生成回复（积力底盘 ai:chat）=====
  function generateReply(customerMsg,sessionName,context){
    return new Promise(function(resolve){
      // 通过积力底盘暴露的 window.__jili_ai_chat 调用
      if(typeof window.__jili_ai_chat !== 'function'){
        log('积力底盘未就绪，无法生成回复','error');
        resolve(null);
        return;
      }
      var prompt = '你是专业客服，请针对以下顾客消息生成简洁友好的回复（100字以内）。\n'
        + (context ? '【背景】'+context.slice(0,300)+'\n' : '')
        + '【顾客消息】' + customerMsg.slice(0,300);
      window.__jili_ai_chat([{role:'user',content:prompt}])
        .then(function(reply){
          if(reply && typeof reply === 'string'){resolve(reply);}
          else if(reply && reply.content){resolve(reply.content);}
          else{log('AI回复为空','error');resolve(null);}
        })
        .catch(function(e){log('AI回复失败: '+e.message,'error');resolve(null);});
    });
  }

  // ===== 上报日志（积力底盘统一管理，此处空实现）=====
  function reportLog(sessionName,customerMsg,reply){
    // 日志由积力底盘 logger 统一管理
    log('[日志] '+sessionName+' | '+customerMsg.slice(0,30)+'...','info');
  }

  // ===== 处理单个会话 =====
  function processSession(item){
    var sessId=getSessionId(item);
    if(STATE.repliedSessions.has(sessId))return Promise.resolve();
    var sessName=getSessionName(item);
    if(!sessName)return Promise.resolve();
    log('\u8fdb\u5165\u4f1a\u8bdd: '+sessName,'info');
    item.click();

    return sleep(2500).then(function(){
      if(isLastMessageFromSelf()){
        log(sessName+' \u5df2\u6709\u56de\u590d\uff0c\u8df3\u8fc7','info');
        STATE.repliedSessions.add(sessId);
        return;
      }
      var customerMsg=getLastCustomerMessage();
      if(!customerMsg){log(sessName+' \u65e0\u5ba2\u4eba\u6d88\u606f','info');return;}
      var context=getRecentContext(5);
      log(sessName+': "'+customerMsg.substring(0,30)+'..."','info');

      return generateReply(customerMsg,sessName,context).then(function(reply){
        if(!reply)return;
        var delay=randomDelay();
        log('\u7b49\u5f85 '+(delay/1000).toFixed(1)+'s \u540e\u56de\u590d','info');
        return sleep(delay).then(function(){
          return sendMessage(reply).then(function(sent){
            if(sent){
              STATE.repliedSessions.add(sessId);
              reportLog(sessName,customerMsg,reply);
              showToast('\u2705 \u5df2\u81ea\u52a8\u56de\u590d '+sessName,'#22c55e');
            }
          });
        });
      });
    });
  }

  // ===== 处理新消息（只处理有未读的）=====
  function processNewMessages(){
    if(!CONFIG.enabled||STATE.processing)return;
    STATE.processing=true;
    var items=getSessionItems();
    STATE.sessionCount=items.length;

    // 只处理有未读标记且非系统消息的会话
    var todo=items.filter(function(item){
      if(isSystemSession(item))return false;
      if(STATE.repliedSessions.has(getSessionId(item)))return false;
      return hasUnread(item);
    });

    if(todo.length===0){STATE.processing=false;return;}
    log('\u53d1\u73b0 '+todo.length+' \u4e2a\u65b0\u54a8\u8be2','info');
    showToast('\ud83d\udce9 \u53d1\u73b0 '+todo.length+' \u4e2a\u65b0\u54a8\u8be2\uff0c\u5f00\u59cb\u81ea\u52a8\u56de\u590d','#4f8cff');

    var chain=Promise.resolve();
    todo.forEach(function(item){
      chain=chain.then(function(){
        if(!CONFIG.enabled)return;
        return processSession(item).then(function(){return sleep(1000);});
      });
    });
    chain.then(function(){STATE.processing=false;}).catch(function(e){
      log('\u5904\u7406\u51fa\u9519: '+e.message,'error');
      STATE.processing=false;
    });
  }

  // ===== MutationObserver 监听新消息 =====
  var _observing=false;
  function startObserver(){
    if(_observing)return;
    _observing=true;
    // 监听会话列表区域的变化
    var target=document.querySelector('[class*=session-list], [class*=conversation-list], [class*=contact-list]');
    if(!target){
      // 更宽泛：监听整个 body 但只关注特定变化
      target=document.body;
    }
    var debounceTimer=null;
    var observer=new MutationObserver(function(mutations){
      if(!CONFIG.enabled)return;
      // 检查是否有新的未读消息相关变化
      var relevant=false;
      for(var i=0;i<mutations.length;i++){
        var m=mutations[i];
        // 新增节点
        if(m.addedNodes.length>0){
          for(var j=0;j<m.addedNodes.length;j++){
            var node=m.addedNodes[j];
            if(node.nodeType===1){
              var cls=(node.className||'')+'';
              var text=(node.innerText||'').slice(0,100);
              // 未读标记出现、新会话卡片、新消息
              if(cls.indexOf('badge')!==-1||cls.indexOf('unread')!==-1||cls.indexOf('dot')!==-1||cls.indexOf('contact')!==-1||cls.indexOf('Conversation')!==-1||cls.indexOf('message')!==-1){
                relevant=true;break;
              }
            }
          }
        }
        // 属性变化（未读数变化）
        if(m.type==='attributes'&&(m.attributeName==='class'||m.attributeName==='style')){
          var t=m.target;
          if(t&&t.className&&(t.className.indexOf('badge')!==-1||t.className.indexOf('unread')!==-1)){
            relevant=true;
          }
        }
        if(relevant)break;
      }
      if(relevant){
        // 防抖：500ms 内多次变化只处理一次
        if(debounceTimer)clearTimeout(debounceTimer);
        debounceTimer=setTimeout(function(){
          log('\u68c0\u6d4b\u5230\u65b0\u6d88\u606f\u53d8\u5316','info');
          processNewMessages();
        },1500);
      }
    });
    observer.observe(target,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style']});
    log('MutationObserver \u5df2\u542f\u52a8\uff0c\u76d1\u542c\u65b0\u6d88\u606f','success');
  }

  // ===== Toast 提示 =====
  function showToast(msg,color){
    var t=document.createElement("div");
    t.style.cssText="position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:999999;background:"+(color||"#4f8cff")+";color:#fff;padding:14px 28px;border-radius:12px;font-size:15px;font-weight:bold;box-shadow:0 4px 20px rgba(0,0,0,.2);font-family:system-ui;transition:opacity .5s;";
    t.textContent=msg;document.body.appendChild(t);
    setTimeout(function(){t.style.opacity="0";setTimeout(function(){try{document.body.removeChild(t);}catch(e){}},500);},3000);
  }

  // ===== 控制面板 =====
  function createPanel(){
    if(document.getElementById('ai-cs-panel'))return;
    var panel=document.createElement('div');
    panel.id='ai-cs-panel';
    panel.innerHTML='<style>'
      +'#ai-cs-panel{position:fixed;bottom:70px;right:20px;z-index:99999;width:280px;background:#fff;border-radius:12px;box-shadow:0 4px 24px rgba(0,0,0,.15);font-family:system-ui;overflow:hidden}'
      +'#ai-cs-panel .hd{background:linear-gradient(135deg,#4f8cff,#6c5ce7);color:#fff;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;user-select:none}'
      +'#ai-cs-panel .hd h3{margin:0;font-size:13px}'
      +'#ai-cs-panel .bd{padding:10px 14px;max-height:240px;overflow-y:auto;font-size:12px}'
      +'#ai-cs-panel .row{display:flex;align-items:center;gap:8px;margin-bottom:8px}'
      +'#ai-cs-panel .sw{width:40px;height:22px;border-radius:11px;background:#ddd;position:relative;cursor:pointer;transition:.3s}'
      +'#ai-cs-panel .sw.on{background:#4f8cff}'
      +'#ai-cs-panel .sw::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:.3s}'
      +'#ai-cs-panel .sw.on::after{left:20px}'
      +'#ai-cs-panel .st{color:#888;margin-bottom:6px}'
      +'#ai-cs-panel .lg{font-size:11px;color:#555}'
      +'#ai-cs-panel .lg .e{padding:2px 0;border-bottom:1px solid #f5f5f5}'
      +'#ai-cs-panel .lg .error{color:#e74c3c}'
      +'#ai-cs-panel .lg .success{color:#27ae60}'
      +'#ai-cs-panel.min .bd{display:none}'
      +'</style>'
      +'<div class="hd"><h3>\ud83e\udd16 AI\u667a\u80fd\u5ba2\u670d</h3><span id="ai-cs-st">\u76d1\u542c\u4e2d</span></div>'
      +'<div class="bd">'
      +'<div class="row"><label>\u81ea\u52a8\u56de\u590d</label><div class="sw on" id="ai-cs-sw"></div></div>'
      +'<div class="st" id="ai-cs-acct">\u8d26\u53f7: -</div>'
      +'<div class="st" id="ai-cs-stats">\u4f1a\u8bdd:0 | \u5df2\u56de\u590d:0</div>'
      +'<div class="st" style="color:#4f8cff;font-size:11px;">\ud83d\udd14 \u6709\u65b0\u54a8\u8be2\u65f6\u81ea\u52a8\u56de\u590d\uff0c\u65e0\u65b0\u6d88\u606f\u65f6\u5b89\u9759\u7b49\u5f85</div>'
      +'<div class="lg" id="ai-cs-lg"></div>'
      +'</div>';
    document.body.appendChild(panel);

    panel.querySelector('.hd').onclick=function(){panel.classList.toggle('min');};
    document.getElementById('ai-cs-sw').onclick=function(e){
      e.stopPropagation();
      CONFIG.enabled=!CONFIG.enabled;
      this.classList.toggle('on',CONFIG.enabled);
      document.getElementById('ai-cs-st').textContent=CONFIG.enabled?'\u76d1\u542c\u4e2d':'\u5df2\u6682\u505c';
      if(CONFIG.enabled){
        startObserver();
        showToast('\u2705 AI\u5ba2\u670d\u5df2\u5f00\u542f','#22c55e');
      }else{
        showToast('\u23f8\ufe0f AI\u5ba2\u670d\u5df2\u6682\u505c','#f59e0b');
      }
    };
  }

  function updatePanel(){
    var st=document.getElementById('ai-cs-stats');
    var lg=document.getElementById('ai-cs-lg');
    var acct=document.getElementById('ai-cs-acct');
    if(!st)return;
    st.textContent='\u4f1a\u8bdd:'+STATE.sessionCount+' | \u5df2\u56de\u590d:'+STATE.replyCount;
    if(acct)acct.textContent='\u8d26\u53f7: '+(STATE.currentAccount||'-');
    if(lg){
      lg.innerHTML=STATE.logs.slice(-8).reverse().map(function(l){
        return '<div class="e '+l.type+'">['+l.ts+'] '+l.msg+'</div>';
      }).join('');
    }
  }

  // ===== 悬浮球 =====
  var fl=document.createElement("div");fl.id="dy-cs-float";
  fl.style.cssText="position:fixed;bottom:20px;right:20px;z-index:99999;background:#4f8cff;color:#fff;padding:12px 20px;border-radius:20px;font-size:14px;font-weight:bold;box-shadow:0 4px 16px rgba(0,0,0,.25);cursor:pointer;font-family:system-ui;transition:all .3s;";
  fl.textContent="\u2705 AI\u5ba2\u670d\u5df2\u6ce8\u5165";
  document.body.appendChild(fl);window.__dy_cs_float=fl;
  fl.onclick=function(){
    var panel=document.getElementById('ai-cs-panel');
    if(panel)panel.classList.toggle('min');
  };

  // ===== 初始化 =====
  function init(){
    CONFIG.pageType=detectPageType();
    getCurrentAccount();
    createPanel();
    log('\u9875\u9762: '+CONFIG.pageType+' | \u8d26\u53f7: '+(STATE.currentAccount||'-'),'info');
    log('\u6a21\u5f0f: \u76d1\u542c\u65b0\u6d88\u606f\uff08\u4e0d\u8f6e\u8be2\uff09','info');
    // 启动 MutationObserver
    startObserver();
    // 首次检查一下有没有未读
    setTimeout(processNewMessages,3000);
    showToast('\u2705 AI\u5ba2\u670d\u5df2\u542f\u52a8\uff0c\u76d1\u542c\u65b0\u54a8\u8be2\u4e2d...','#4f8cff');
  }

  window.__AI_CS={init:init,CONFIG:CONFIG,STATE:STATE,processNewMessages:processNewMessages};
  init();
})();
