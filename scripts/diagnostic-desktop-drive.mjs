import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const port=3211, server=spawn('node',['scripts/serve-static.mjs',String(port)],{cwd:process.cwd(),stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms)); let checks=0;
const ok=(n,c,x='')=>{console.log(c?'PASS':'FAIL',n,x); if(!c)process.exitCode=1; else checks++;};
const dir='/home/hatch/workspace/your_files/studypulse-diagnostic-desktop'; await mkdir(dir,{recursive:true});
try{
 for(let i=0;i<40;i++){try{const r=await fetch(`http://localhost:${port}`); if(r.ok)break;}catch{} await wait(300);}
 const browser=await chromium.launch({executablePath:'/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',args:['--no-sandbox']});
 const errors=[];
 async function guestPage(width,height){
  const ctx=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
  const page=await ctx.newPage(); page.on('pageerror',e=>errors.push(e.message)); page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.goto(`http://localhost:${port}/index.html`,{waitUntil:'networkidle'});
  await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();}); await page.reload({waitUntil:'networkidle'}); await wait(700);
  // desktop landing narrow check before sign-in
  if(width>1000){
    const boxes=await page.locator('.signin-grid > .card').evaluateAll(els=>els.map(e=>{const r=e.getBoundingClientRect();return{x:r.x,width:r.width}}));
    ok('landing sign-in cards balanced desktop',boxes.length===2&&Math.abs(boxes[0].width-boxes[1].width)<2&&boxes[1].x>boxes[0].x+boxes[0].width-1,JSON.stringify(boxes));
    ok('landing desktop no overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
  await page.getByRole('button',{name:'Continue as guest'}).first().click(); await wait(700);
  await page.goto(`http://localhost:${port}/diagnostic.html`,{waitUntil:'networkidle'}); await wait(700);
  return {ctx,page};
 }
 const {ctx,page}=await guestPage(1440,1000);
 const geo=await page.evaluate(()=>{
  const box=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right}};
  const wrap=box('.wrap');
  return {wrap,one:box('.diagnostic-step-one'),material:box('.material-card'),three:box('.diagnostic-step-three'),four:box('.diagnostic-step-four'),save:box('.diagnostic-save-card'),circle:[...document.querySelectorAll('.diagnostic-circle-grid > .card')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,width:r.width}}),overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
 });
 console.log('GEOMETRY',JSON.stringify(geo));
 ok('step1 wide full content width',Math.abs(geo.one.width-(geo.wrap.width-56))<3);
 ok('material full width',Math.abs(geo.material.width-geo.one.width)<2);
 ok('quick check and today equal side by side',Math.abs(geo.three.width-geo.four.width)<2&&Math.abs(geo.three.y-geo.four.y)<2&&geo.four.x>geo.three.x);
 ok('summary full width',Math.abs(geo.save.width-geo.one.width)<2);
 ok('create/join balanced equal',geo.circle.length===2&&Math.abs(geo.circle[0].width-geo.circle[1].width)<2);
 ok('desktop no overflow',geo.overflow<=0);
 await page.locator('.diagnostic-step-one').scrollIntoViewIfNeeded(); await wait(400); await page.screenshot({path:`${dir}/diagnostic-desktop-1440.png`}); await page.locator('.diagnostic-step-three').scrollIntoViewIfNeeded(); await wait(400); await page.screenshot({path:`${dir}/diagnostic-desktop-steps34-1440.png`});
 await page.getByLabel('Course',{exact:true}).fill('MTH 101');
 await page.getByLabel('Topic focus').selectOption('Integration by Parts');
 await page.getByRole('button',{name:'Save diagnostic',exact:true}).click(); await wait(500);
 ok('desktop save confirmation',/Saved at|Your plan is built/.test(await page.locator('body').innerText()));
 await page.locator('.bottom-nav a',{hasText:'Today'}).click(); await wait(700);
 ok('desktop nav to today.html stays',new URL(page.url()).pathname==='/today.html');
 // all app pages desktop overflow + content width
 for(const f of ['today','circle','session','board','progress','diagnostic']){
  await page.goto(`http://localhost:${port}/${f}.html`,{waitUntil:'networkidle'}); await wait(600);
  const m=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,wrap:document.querySelector('.wrap')?.getBoundingClientRect().width}));
  ok(`${f} desktop no overflow, wide wrap`,m.overflow<=0&&m.wrap>1100,JSON.stringify(m));
 }
 await ctx.close();
 const m=await guestPage(412,850);
 const mg=await m.page.evaluate(()=>({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,one:document.querySelector('.diagnostic-step-one').getBoundingClientRect().width,three:document.querySelector('.diagnostic-step-three').getBoundingClientRect().width,four:document.querySelector('.diagnostic-step-four').getBoundingClientRect().width,threeY:document.querySelector('.diagnostic-step-three').getBoundingClientRect().y,fourY:document.querySelector('.diagnostic-step-four').getBoundingClientRect().y}));
 ok('mobile stacked full width no overflow',mg.overflow<=0&&mg.one>350&&mg.three>350&&mg.fourY>mg.threeY,JSON.stringify(mg));
 await m.page.locator('.diagnostic-step-one').scrollIntoViewIfNeeded(); await wait(400); await m.page.screenshot({path:`${dir}/diagnostic-mobile-412.png`});
 await m.page.getByLabel('Course',{exact:true}).fill('PHY 101');
 await m.page.getByLabel('Topic focus').selectOption({index:1});
 await m.page.getByRole('button',{name:'Save diagnostic',exact:true}).click(); await wait(500);
 ok('mobile save works',/Saved at|Your plan is built/.test(await m.page.locator('body').innerText()));
 await m.ctx.close(); await browser.close();
 ok('no console/page errors',errors.length===0,errors.join(' | '));
 console.log(`CHECKS ${checks}`);
}finally{server.kill();}
