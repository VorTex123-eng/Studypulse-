import { chromium } from 'playwright-core'; import { spawn } from 'node:child_process';
const srv=spawn('node',['scripts/serve-static.mjs'],{cwd:'/home/hatch/workspace/studypulse',env:{...process.env,PORT:'3219'},stdio:'ignore'});
await new Promise(r=>setTimeout(r,1200));
const post=async(body)=>fetch('http://localhost:3219/api/circle',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
await post({code:'UIFIX1',action:'join',memberId:'a',name:'Eghosa',topic:'Motion',progress:20,status:'ready'});
await post({code:'UIFIX1',action:'join',memberId:'b',name:'Guest student',topic:'Motion',progress:40,status:'studying'});
for(let i=1;i<=8;i++) await post({code:'UIFIX1',action:'message',memberId:'b',name:'Guest student',text:`Check-in ${i}: keep going, you are close.`});
const b=await chromium.launch({executablePath:'/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',args:['--no-sandbox']});
for(const [name,w,h] of [['circle-mobile',412,915],['circle-tablet',820,1180],['circle-desktop',1440,1000]]){
 const ctx=await b.newContext({viewport:{width:w,height:h}});const p=await ctx.newPage();
 await p.goto('http://localhost:3219/index.html');
 await p.evaluate(()=>localStorage.setItem('studypulse-v2',JSON.stringify({profile:{name:'Eghosa',email:'',guest:true},onboarded:true,course:'PHY 101',topic:'Motion',circleCode:'UIFIX1',joined:true,circleName:'Eghosa',plan:{minutes:25,intensity:'steady'}})));
 await p.goto('http://localhost:3219/circle.html');await p.waitForTimeout(9500);
 const info=await p.evaluate(()=>({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
   checkins:document.querySelectorAll('.circle-messages-card .msg').length,
   toggle:[...document.querySelectorAll('.feed-toggle')].map(e=>e.textContent),
   settingsCols:getComputedStyle(document.querySelector('.circle-settings-actions')).gridTemplateColumns,
   btns:[...document.querySelectorAll('.circle-settings-actions .btn')].map(e=>[e.textContent.trim(),Math.round(e.getBoundingClientRect().x),Math.round(e.getBoundingClientRect().y),Math.round(e.getBoundingClientRect().width)])}));
 console.log(name,JSON.stringify(info));
 await p.addStyleTag({content:'*{animation:none!important;transition:none!important}.drawer-overlay,.boot-screen{display:none!important}'});await p.locator('.circle-settings-card').scrollIntoViewIfNeeded();await p.waitForTimeout(300);
 await p.screenshot({path:`/home/hatch/workspace/your_files/studypulse-circle-ui/${name}.png`});
 if(name==='circle-mobile'){
   await p.locator('.circle-messages-card .feed-toggle').click();await p.waitForTimeout(300);
   console.log('expanded',await p.evaluate(()=>({n:document.querySelectorAll('.circle-messages-card .msg').length,h:document.querySelector('.circle-messages-card .circle-feed-list').clientHeight,scroll:document.querySelector('.circle-messages-card .circle-feed-list').scrollHeight})));
   await p.locator('.circle-messages-card').scrollIntoViewIfNeeded();await p.screenshot({path:'/home/hatch/workspace/your_files/studypulse-circle-ui/circle-mobile-expanded.png'});
 }
 await ctx.close();
}
await b.close();srv.kill();
