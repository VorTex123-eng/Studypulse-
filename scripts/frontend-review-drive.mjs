import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const server = spawn('node', ['scripts/serve-static.mjs', '3203'], { cwd: '/home/hatch/workspace/studypulse', stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let checks=0; const ok=(n,c,e='')=>{console.log(c?'PASS':'FAIL',n,e); if(!c)process.exitCode=1; else checks++;};
try{
 for(let i=0;i<40;i++){try{const r=await fetch('http://localhost:3203/index.html');if(r.ok)break}catch{} await wait(400)}
 const browser=await chromium.launch({executablePath:'/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',args:['--no-sandbox']});
 const errors=[];
 const ctx=await browser.newContext({viewport:{width:412,height:850},deviceScaleFactor:1});
 const page=await ctx.newPage(); page.on('console',m=>{if(m.type()==='error')errors.push(m.text())}); page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:3203/today.html?demo=true',{waitUntil:'networkidle'}); await wait(900);
 const font=await page.evaluate(()=>({body:getComputedStyle(document.body).fontFamily,h1:getComputedStyle(document.querySelector('h1')).fontFamily,loaded:[...document.fonts].map(f=>f.family+':'+f.status)}));
 ok('Manrope/DM Sans loaded computed',/Manrope/.test(font.h1)&&/DM Sans/.test(font.body),JSON.stringify(font));
 let body=await page.locator('body').innerText();
 ok('Today names + demo labels visible',body.includes('Ada')&&body.includes('demo')&&await page.locator('.orbit-name').first().isVisible());
 ok('Today plan + Continue session first',body.includes('Continue session')&&body.includes('min')&&await page.locator('.plan-start').isVisible());
 ok('Adjust today collapsed',await page.locator('.adjust-today').evaluate(e=>!e.open));
 await page.screenshot({path:'/tmp/sp-review-mobile-today.png',fullPage:false});
 for(const [label,path] of [['Circle','circle'],['Session','session'],['Board','board'],['Progress','progress'],['Today','today']]){
   await page.locator('.bottom-nav a',{hasText:label}).click(); await wait(900);
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
   const geom=await page.evaluate(()=>{const c=document.querySelector('.floating-cta')?.getBoundingClientRect();const n=document.querySelector('.bottom-nav')?.getBoundingClientRect();return{cBottom:c?.bottom,nTop:n?.top,cH:c?.height}});
   ok(`${label} page stays, no overflow, CTA above nav`,new URL(page.url()).pathname===`/${path}.html`&&overflow<=0&&geom.cBottom<=geom.nTop,JSON.stringify({overflow,...geom}));
   await page.screenshot({path:`/tmp/sp-review-mobile-${path}.png`});
 }
 // Session planned timer: fresh guest with plan via demo already active? demo session not started, plan exists
 await page.goto('http://localhost:3203/session.html?demo=true',{waitUntil:'networkidle'}); await wait(900);
 const timerText=await page.locator('.timer').innerText();
 ok('Timer shows planned duration not 00:00',timerText!=='00:00'&&/^\d\d:\d\d$/.test(timerText),timerText);
 ok('Phase indicator present',await page.locator('.session-steps li').count()===3);
 // Progress empty honest: guest fresh context
 const g=await browser.newContext({viewport:{width:412,height:850}}); const gp=await g.newPage(); gp.on('pageerror',e=>errors.push(e.message));
 await gp.goto('http://localhost:3203/index.html',{waitUntil:'networkidle'}); await gp.evaluate(()=>{localStorage.clear();sessionStorage.clear()}); await gp.reload({waitUntil:'networkidle'}); await wait(700);
 await gp.locator('#signin').getByRole('button',{name:'Continue as guest'}).click(); await wait(900);
 ok('guest empty lands Today',new URL(gp.url()).pathname==='/today.html');
 await gp.locator('.bottom-nav a',{hasText:'Progress'}).click(); await wait(900);
 body=await gp.locator('body').innerText();
 ok('Progress honest empty + categories',body.toLowerCase().includes('no chart yet')&&body.toLowerCase().includes('consistency')&&body.toLowerCase().includes('academic')&&body.toLowerCase().includes('wellbeing')&&await gp.locator('.progress-empty-bars').count()===0);
 await gp.screenshot({path:'/tmp/sp-review-mobile-progress-empty.png'});
 await gp.goto('http://localhost:3203/diagnostic.html',{waitUntil:'networkidle'}); await wait(900);
 body=await gp.locator('body').innerText();
 ok('Diagnostic guided steps + save',body.toLowerCase().includes('step 1 of 4')&&body.toLowerCase().includes('step 4 of 4')&&body.includes('Save diagnostic'));
 const seg=await gp.evaluate(()=>{const b=[...document.querySelectorAll('.segmented button')];return{selected:b.filter(x=>x.classList.contains('selected')).length,filled:b.filter(x=>x.classList.contains('filled')).length}});
 ok('Segmented only selected highlighted',seg.filled===0&&seg.selected>=3,JSON.stringify(seg));
 const stepper=await gp.evaluate(()=>{const el=document.querySelector('.pill-stepper');const plus=el.querySelector('button:last-child');const r=plus.getBoundingClientRect();return{right:r.right,width:innerWidth,visible:r.right<=innerWidth}});
 ok('Sleep stepper plus not clipped',stepper.visible,JSON.stringify(stepper));
 await gp.screenshot({path:'/tmp/sp-review-mobile-diagnostic.png'});
 // Circle clipping demo mobile
 await page.goto('http://localhost:3203/circle.html?demo=true',{waitUntil:'networkidle'}); await wait(900);
 const clip=await page.evaluate(()=>[...document.querySelectorAll('.circle-orbit-person,.member')].every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1}));
 body=await page.locator('body').innerText();
 ok('Circle no clipping + identity/target/encourage',clip&&body.includes('MTH 101')&&body.toLowerCase().includes('shared target')&&body.includes('Encourage'));
 // Desktop centered
 const d=await browser.newContext({viewport:{width:1440,height:900}}); const dp=await d.newPage();
 await dp.goto('http://localhost:3203/today.html?demo=true',{waitUntil:'networkidle'}); await wait(900);
 const center=await dp.evaluate(()=>{const r=document.querySelector('.wrap').getBoundingClientRect();return{left:r.left,right:innerWidth-r.right,width:r.width}});
 ok('Desktop centered',Math.abs(center.left-center.right)<=2,JSON.stringify(center));
 await dp.screenshot({path:'/tmp/sp-review-desktop-today.png'});
 ok('console/page errors none',errors.length===0,errors.join(' | '));
 console.log(`TOTAL ${checks} checks`);
 await browser.close();
}finally{server.kill()}
