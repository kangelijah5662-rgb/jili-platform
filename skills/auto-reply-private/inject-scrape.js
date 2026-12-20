(function(){
'use strict';
if(window.__jili_pm_v2){return;}
window.__jili_pm_v2=true;

// ===== 浮动状态球 =====
var fl=document.createElement('div');
fl.id='__jili_pm_badge';
fl.style.cssText='position:fixed;bottom:20px;right:20px;z-index:99999;background:#6c5ce7;color:#fff;padding:8px 16px;border-radius:20px;font-size:13px;font-weight:bold;box-shadow:0 4px 16px rgba(108,92,231,.4);font-family:system-ui;cursor:pointer;transition:all .3s';
fl.textContent='💬 私信监控中';
document.body.appendChild(fl);

function setStatus(text,color,ms){
  fl.textContent=text;
  fl.style.background=color||'#6c5ce7';
  if(ms)setTimeout(function(){fl.textContent='💬 私信监控中';fl.style.background='#6c5ce7';},ms);
}

// ===== 平台检测 =====
function detectPlatform(){
  var u=location.href;
  if(u.indexOf('life-data.cn')!==-1||u.indexOf('douyin.com')!==-1)return'douyin';
  if(u.indexOf('meituan.com')!==-1)return'meituan';
  return'unknown';
}

// ===== 消息采集 =====
var seen=new Set();

function extractMessages(){
  var platform=detectPlatform();
  var msgs=[];
  var selectors=platform==='douyin'
    ?['.chat-item','[class*="chat-item"]','[class*="message-item"]','[class*="msg-item"]']
    :['[class*="chat-message"]','[class*="message-content"]','[class*="msg-bubble"]'];

  var items=[];
  selectors.forEach(function(sel){
    try{var found=document.querySelectorAll(sel);found.forEach(function(el){items.push(el);});}catch(e){}
  });

  // 去重
  var unique=[];
  var seen2=new Set();
  items.forEach(function(el){
    if(!seen2.has(el)){seen2.add(el);unique.push(el);}
  });

  unique.forEach(function(el){
    var text=(el.innerText||'').trim().replace(/\s+/g,' ');
    if(!text||text.length<2||text.length>1000)return;
    if(text.includes('系统消息')||text.includes('订单提醒')||text.includes('欢迎关注'))return;
    // 跳过商家自己的消息（通常在右侧）
    var isRight=el.classList.toString().includes('right')||el.classList.toString().includes('self')||el.classList.toString().includes('mine');
    if(isRight)return;
    var key=platform+':'+text.slice(0,50);
    if(seen.has(key))return;
    seen.add(key);
    var userId=el.getAttribute('data-uid')||el.getAttribute('data-user-id')||el.getAttribute('data-id')||'';
    msgs.push({userId:userId,content:text,platform:platform,capturedAt:new Date().toISOString()});
  });
  return msgs;
}

// ===== 上报消息 =====
function reportMessages(msgs){
  if(!msgs||!msgs.length)return;
  msgs.forEach(function(msg){
    if(typeof window.__jili_pm_save==='function'){
      window.__jili_pm_save(msg)
        .then(function(r){
          if(r&&r.ok&&!r.duplicate){
            setStatus('📨 新私信: '+msg.content.slice(0,12)+'...','#00b894',3000);
          }
        })
        .catch(function(e){console.warn('[jili-pm] 上报失败:',e.message);});
    }
  });
}

// ===== MutationObserver 实时监听 =====
var debounceTimer=null;
var observer=new MutationObserver(function(mutations){
  var hasChatChange=false;
  for(var i=0;i<mutations.length;i++){
    var m=mutations[i];
    if(m.addedNodes.length>0){
      // 检查新增节点是否在聊天区域
      for(var j=0;j<m.addedNodes.length;j++){
        var node=m.addedNodes[j];
        if(node.nodeType===1){
          var cls=(node.className||'').toString();
          if(cls.includes('chat')||cls.includes('message')||cls.includes('msg')){
            hasChatChange=true;break;
          }
        }
      }
    }
    if(hasChatChange)break;
  }
  if(!hasChatChange)return;
  clearTimeout(debounceTimer);
  debounceTimer=setTimeout(function(){
    var msgs=extractMessages();
    reportMessages(msgs);
  },500); // 500ms防抖
});

observer.observe(document.body,{childList:true,subtree:true});

// ===== 自动发送回复 =====
// 主进程AI回复完成后会调用此函数
window.__jili_pm_send_reply=function(replyText,userId){
  try{
    // 尝试找到对应用户的输入框
    var inputSelectors=['textarea[placeholder*="回复"]','textarea[placeholder*="输入"]','[contenteditable="true"][class*="input"]','textarea.reply-input','.chat-input textarea','textarea'];
    var input=null;
    for(var i=0;i<inputSelectors.length;i++){
      var el=document.querySelector(inputSelectors[i]);
      if(el){
        var rect=el.getBoundingClientRect();
        if(rect.width>50&&rect.height>10){input=el;break;}
      }
    }
    if(!input){
      setStatus('⚠️ 未找到输入框','#fdcb6e',3000);
      return{ok:false,error:'未找到输入框'};
    }
    // 聚焦并填入文字（兼容React合成事件）
    input.focus();
    var proto=Object.getPrototypeOf(input);
    var setter=Object.getOwnPropertyDescriptor(proto,'value')&&Object.getOwnPropertyDescriptor(proto,'value').set
      ||Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')&&Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set
      ||Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')&&Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    if(setter){setter.call(input,replyText);}
    else{input.value=replyText;}
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
    input.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,keyCode:13}));
    setStatus('✅ 回复已填入','#00b894',3000);
    return{ok:true};
  }catch(e){
    setStatus('❌ '+e.message,'#d63031',3000);
    return{ok:false,error:e.message};
  }
};

// ===== 停止监控 =====
window.__jili_pm_stop=function(){
  observer.disconnect();
  clearTimeout(debounceTimer);
  seen.clear();
  setStatus('⏹ 监控已停止','#636e72');
  delete window.__jili_pm_v2;
};

// ===== 初始扫描 =====
setTimeout(function(){
  var msgs=extractMessages();
  reportMessages(msgs);
},1500);

setStatus('✅ 监控已启动','#00b894',2000);
})();
