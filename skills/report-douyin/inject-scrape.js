(function(){
if(window.__dy_scrape_injected){window.__dy_float&&(window.__dy_float.style.background="#22c55e",window.__dy_float.textContent="\u2705 \u91c7\u96c6\u5df2\u6ce8\u5165");return;}
window.__dy_scrape_injected=true;
// API已移除，通过积力底盘IPC通信
// Token/登录已移除，积力底盘统一管理

var fl=document.createElement("div");fl.id="dy-scrape-float";fl.style.cssText="position:fixed;bottom:20px;right:20px;z-index:99999;background:#22c55e;color:#fff;padding:12px 20px;border-radius:20px;font-size:14px;font-weight:bold;box-shadow:0 4px 16px rgba(0,0,0,.25);cursor:pointer;font-family:system-ui;transition:all .3s;";fl.textContent="\u2705 \u91c7\u96c6\u5df2\u6ce8\u5165";document.body.appendChild(fl);window.__dy_float=fl;

var cruiseBtn=document.createElement("div");cruiseBtn.style.cssText="position:fixed;bottom:70px;right:20px;z-index:99999;background:linear-gradient(135deg,#4f8cff,#6c5ce7);color:#fff;padding:12px 20px;border-radius:20px;font-size:14px;font-weight:bold;box-shadow:0 4px 16px rgba(79,140,255,.4);cursor:pointer;font-family:system-ui;transition:all .3s;";cruiseBtn.textContent="\ud83d\ude80 \u4e00\u952e\u5de1\u822a\u91c7\u96c6";document.body.appendChild(cruiseBtn);

function detectSection(){var u=location.href;if(u.indexOf("trade/my/chain/analysis")!==-1)return"trade";if(u.indexOf("flow/my/overview")!==-1)return"flow";if(u.indexOf("product/my/chain/overview")!==-1)return"product";return null;}

function collectPageData(){var bodyText=(document.body&&document.body.innerText||"").trim();var section=detectSection();if(!section)return null;var text="",s;
if(section==="trade"){s=bodyText.indexOf("\u6838\u5fc3\u6570\u636e\u4e0e\u8d8b\u52bf");text=s>0?bodyText.slice(s):bodyText.slice(300);}
else if(section==="flow"){s=bodyText.indexOf("\u6838\u5fc3\u6982\u89c8");text=s>0?bodyText.slice(s):bodyText.slice(300);}
else if(section==="product"){s=bodyText.indexOf("\u66dd\u5149-\u6210\u4ea4\u8f6c\u5316");text=s>0?bodyText.slice(s):bodyText.slice(300);}
var tables=[];var tbs=document.querySelectorAll("table");for(var k=0;k<Math.min(tbs.length,10);k++){var tt=(tbs[k].innerText||"").replace(/\s+/g," ").trim();if(tt.length>20)tables.push(tt.slice(0,4000));}
return{capturedAt:new Date().toISOString(),pageUrl:location.href,section:section,text:text.slice(0,8000),tables:tables};}

// ========== 用隐藏 form+iframe 提交数据（绕过 CORS） ==========
var _uploadFrame;
function getUploadFrame(){
if(!_uploadFrame){_uploadFrame=document.createElement("iframe");_uploadFrame.name="dy_upload_"+Date.now();_uploadFrame.style.cssText="display:none;width:0;height:0;";document.body.appendChild(_uploadFrame);}
return _uploadFrame;
}

function postViaForm(url, payload, cb){
var frame=getUploadFrame();
var form=document.createElement("form");
form.method="POST";form.action=url;form.target=frame.name;form.style.display="none";
var input=document.createElement("input");
input.type="hidden";input.name="payload";input.value=JSON.stringify(payload);
form.appendChild(input);document.body.appendChild(form);
var done=false;
function finish(ok){if(done)return;done=true;document.body.removeChild(form);if(cb)cb(ok);}
frame.onload=function(){finish(true);};
setTimeout(function(){finish(false);},60000);
form.submit();
}

function reportCurrent(cb){
var data=collectPageData();
if(!data){fl.style.background="#f59e0b";fl.textContent="\u26a0\ufe0f \u975e\u6570\u636e\u9875\u9762";if(cb)cb(false);return;}
fl.style.background="#3b82f6";fl.textContent="\u23f3 \u91c7\u96c6 "+data.section+"...";
if(typeof window.__jili_report_data==="function"){window.__jili_report_data({section:data.section,data:data}).then(function(){fl.style.background="#22c55e";fl.textContent="✅ "+data.section+" 完成";if(cb)cb(true);}).catch(function(){fl.style.background="#ef4444";fl.textContent="❌ "+data.section+" 失败";if(cb)cb(false);});}else{fl.style.background="#f59e0b";fl.textContent="⚠️ 底盘未就绪";if(cb)cb(false);}
}

function getGroupId(){try{return new URL(location.href).searchParams.get("groupid")||"";}catch(e){return"";}}
function buildUrl(route){var u=new URL("https://www.life-data.cn"+route);var gid=getGroupId();if(gid)u.searchParams.set("groupid",gid);return u.toString();}

var ROUTES=[
{route:"/trade/my/chain/analysis",section:"trade"},
{route:"/flow/my/overview",section:"flow"},
{route:"/product/my/chain/overview",section:"product"}
];

// ========== iframe 采集其他页面 ==========
function collectViaIframe(url, section, cb){
fl.style.background="#3b82f6";fl.textContent="\u23f3 \u52a0\u8f7d "+section+"...";
var iframe=document.createElement("iframe");
iframe.style.cssText="position:fixed;bottom:0;right:0;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1;";
iframe.src=url;
document.body.appendChild(iframe);
var timeout=setTimeout(function(){
try{document.body.removeChild(iframe);}catch(e){}
fl.textContent="\u26a0\ufe0f "+section+" \u8d85\u65f6";fl.style.background="#f59e0b";
cb(false);
},25000);
iframe.onload=function(){
setTimeout(function(){
try{
var doc=iframe.contentDocument||iframe.contentWindow.document;
var bodyText=(doc.body&&doc.body.innerText||"").trim();
var text="";
if(section==="trade"){var s=bodyText.indexOf("\u6838\u5fc3\u6570\u636e\u4e0e\u8d8b\u52bf");text=s>0?bodyText.slice(s):bodyText.slice(300);}
else if(section==="flow"){var s2=bodyText.indexOf("\u6838\u5fc3\u6982\u89c8");text=s2>0?bodyText.slice(s2):bodyText.slice(300);}
else if(section==="product"){var s3=bodyText.indexOf("\u66dd\u5149-\u6210\u4ea4\u8f6c\u5316");text=s3>0?bodyText.slice(s3):bodyText.slice(300);}
var tables=[];var tbs=doc.querySelectorAll("table");
for(var k=0;k<Math.min(tbs.length,10);k++){var tt=(tbs[k].innerText||"").replace(/\s+/g," ").trim();if(tt.length>20)tables.push(tt.slice(0,4000));}
var data={capturedAt:new Date().toISOString(),pageUrl:url,section:section,text:text.slice(0,8000),tables:tables};
clearTimeout(timeout);
try{document.body.removeChild(iframe);}catch(e){}
fl.textContent="\u23f3 \u4e0a\u62a5 "+section+"...";
if(typeof window.__jili_report_data==="function"){window.__jili_report_data({section:section,data:data}).then(function(){fl.textContent="✅ "+section+" 完成";fl.style.background="#22c55e";cb(true);}).catch(function(){fl.textContent="❌ "+section+" 失败";fl.style.background="#ef4444";cb(false);});}else{cb(false);}
}catch(e){
clearTimeout(timeout);
try{document.body.removeChild(iframe);}catch(e2){}
fl.textContent="\u26a0\ufe0f "+section+" \u8de8\u57df\u9650\u5236";fl.style.background="#f59e0b";
cb(false);
}
},8000);
};
}

function generateReport(cb){
fl.textContent="\ud83d\udcca \u751f\u6210\u62a5\u544a\u4e2d...";fl.style.background="#8b5cf6";
cruiseBtn.textContent="\ud83d\udcca \u751f\u6210\u62a5\u544a\u4e2d...";
if(typeof window.__jili_generate_report==="function"){window.__jili_generate_report().then(function(){fl.textContent="✅ 报告已生成！";fl.style.background="#22c55e";cruiseBtn.textContent="✅ 巡航完成";cruiseBtn.style.background="#22c55e";if(cb)cb(true);}).catch(function(){fl.textContent="⚠️ 报告失败";fl.style.background="#f59e0b";cruiseBtn.textContent="🚀 一键巡航采集";if(cb)cb(false);});}else{if(cb)cb(false);}
}

var cruising=false;
cruiseBtn.onclick=function(){
if(cruising)return;cruising=true;
cruiseBtn.textContent="\ud83d\ude80 \u5de1\u822a\u4e2d (0/3)...";cruiseBtn.style.background="#3b82f6";
var currentSection=detectSection();
var routesToCollect=[];
for(var i=0;i<ROUTES.length;i++){if(ROUTES[i].section!==currentSection)routesToCollect.push(ROUTES[i]);}

reportCurrent(function(){
var done=1;
cruiseBtn.textContent="\ud83d\ude80 \u5de1\u822a\u4e2d ("+done+"/3)...";
function collectNext(idx){
if(idx>=routesToCollect.length){generateReport(function(){cruising=false;});return;}
var r=routesToCollect[idx];
collectViaIframe(buildUrl(r.route),r.section,function(){
done++;cruiseBtn.textContent="\ud83d\ude80 \u5de1\u822a\u4e2d ("+done+"/3)...";
setTimeout(function(){collectNext(idx+1);},1000);
});
}
collectNext(0);
});
};

fl.onclick=function(){reportCurrent();};
setTimeout(function(){reportCurrent();},4000);
var lastUrl=location.href;
setInterval(function(){if(location.href!==lastUrl){lastUrl=location.href;setTimeout(function(){reportCurrent();},3000);}},1500);
})();
