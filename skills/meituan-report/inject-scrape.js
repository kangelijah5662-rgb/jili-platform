(function(){
if(window.__mt_scrape_injected){window.__mt_float&&(window.__mt_float.style.background='#22c55e',window.__mt_float.textContent='✅ 采集已注入');return;}
window.__mt_scrape_injected=true;

var fl=document.createElement('div');
fl.id='mt-scrape-float';
fl.style.cssText='position:fixed;bottom:20px;right:20px;z-index:99999;background:#22c55e;color:#fff;padding:12px 20px;border-radius:20px;font-size:14px;font-weight:bold;box-shadow:0 4px 16px rgba(0,0,0,.25);cursor:pointer;font-family:system-ui;transition:all .3s;';
fl.textContent='✅ 美团采集已注入';
document.body.appendChild(fl);
window.__mt_float=fl;

var cruiseBtn=document.createElement('div');
cruiseBtn.style.cssText='position:fixed;bottom:70px;right:20px;z-index:99999;background:linear-gradient(135deg,#ff6900,#ffb800);color:#fff;padding:12px 20px;border-radius:20px;font-size:14px;font-weight:bold;box-shadow:0 4px 16px rgba(255,105,0,.4);cursor:pointer;font-family:system-ui;';
cruiseBtn.textContent='🚀 一键巡航采集';
document.body.appendChild(cruiseBtn);

function detectSection(){
  var u=location.href;
  if(u.indexOf('/data/trade')!==-1||u.indexOf('/data/overview')!==-1)return'trade';
  if(u.indexOf('/data/flow')!==-1||u.indexOf('/data/traffic')!==-1)return'flow';
  if(u.indexOf('/data/review')!==-1||u.indexOf('/review')!==-1)return'review';
  return null;
}

function extractNumbers(text){
  var nums=[];
  var matches=text.match(/[0-9,]+\.?[0-9]*/g)||[];
  matches.forEach(function(m){var n=parseFloat(m.replace(/,/g,''));if(!isNaN(n))nums.push(n);});
  return nums;
}

function collectPageData(){
  var bodyText=(document.body&&document.body.innerText||'').trim();
  var section=detectSection();
  if(!section)return null;
  var tables=[];
  var tbs=document.querySelectorAll('table');
  for(var k=0;k<Math.min(tbs.length,10);k++){
    var tt=(tbs[k].innerText||'').replace(/\s+/g,' ').trim();
    if(tt.length>20)tables.push(tt.slice(0,4000));
  }
  // 提取日期范围
  var dateRange=null;
  var dateMatch=bodyText.match(/(\d{4}[.-]\d{2}[.-]\d{2})\s*[～~\-至]\s*(\d{4}[.-]\d{2}[.-]\d{2})/);
  if(dateMatch)dateRange={start:dateMatch[1],end:dateMatch[2]};
  return{
    capturedAt:new Date().toISOString(),
    pageUrl:location.href,
    section:section,
    text:bodyText.slice(0,8000),
    tables:tables,
    dateRange:dateRange
  };
}

function reportCurrent(cb){
  var data=collectPageData();
  if(!data){fl.style.background='#f59e0b';fl.textContent='⚠️ 非数据页面';if(cb)cb(false);return;}
  fl.style.background='#3b82f6';fl.textContent='⏳ 采集 '+data.section+'...';
  if(typeof window.__jili_mt_report_data==='function'){
    window.__jili_mt_report_data({section:data.section,data:data}).then(function(){
      fl.style.background='#22c55e';fl.textContent='✅ '+data.section+' 完成';if(cb)cb(true);
    }).catch(function(){
      fl.style.background='#ef4444';fl.textContent='❌ '+data.section+' 失败';if(cb)cb(false);
    });
  }else{
    fl.style.background='#f59e0b';fl.textContent='⚠️ 底盘未就绪';if(cb)cb(false);
  }
}

// 美团商家数据页面路由
var ROUTES=[
  {url:'https://e.meituan.com/data/trade',section:'trade'},
  {url:'https://e.meituan.com/data/flow',section:'flow'},
  {url:'https://e.meituan.com/review',section:'review'}
];

var cruiseIndex=0;
function cruiseNext(){
  if(cruiseIndex>=ROUTES.length){
    fl.style.background='#8b5cf6';
    fl.textContent='🎉 巡航完成！生成报告...';
    cruiseBtn.style.display='none';
    if(typeof window.__jili_mt_generate==='function'){
      window.__jili_mt_generate({}).then(function(r){
        fl.textContent=r&&r.ok?'✅ 报告已生成':'⚠️ 报告生成失败';
      });
    }
    return;
  }
  var route=ROUTES[cruiseIndex++];
  fl.style.background='#3b82f6';
  fl.textContent='⏳ 跳转 '+route.section+'...';
  location.href=route.url;
}

cruiseBtn.onclick=function(){
  cruiseIndex=0;
  cruiseNext();
};

// 自动采集当前页
setTimeout(function(){
  var section=detectSection();
  if(section){
    reportCurrent(function(ok){
      if(ok && typeof window.__mt_cruise_auto!=='undefined'){
        setTimeout(cruiseNext,800);
      }
    });
  }
},1200);

})();
