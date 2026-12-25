import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const out='/home/hatch/workspace/your_files/studypulse-session-accordion';
await mkdir(out,{recursive:true});
const srv=spawn('node',['scripts/serve-static.mjs'],{env:{...process.env,PORT:'3256'},stdio:'ignore'});
await new Promise(r=>setTimeout(r,1200));
const browser=await chromium.launch({executablePath:'/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',args:['--no-sandbox']});
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
 const page=await ctx.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:3256/index.html'); await page.waitForTimeout(1300);
 await page.locator('#how').scrollIntoViewIfNeeded(); await page.waitForTimeout(600);
 await page.screenshot({path:`${out}/background-landing-desktop.png`});
 const landingOpacity=await page.evaluate(()=>getComputedStyle(document.querySelector('#how'),'::before').opacity);
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.getByRole('button',{name:'Continue as guest'}).first().click();
 await page.waitForURL('**/today.html'); await page.waitForTimeout(1200);
 await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('studypulse-v2'));Object.assign(s,{course:'CHM101',topic:'Atomic Theory',onboarded:true,materialText:'Atomic radius decreases across a period because nuclear charge increases.',aiConsent:true});localStorage.setItem('studypulse-v2',JSON.stringify(s));});
 for(const name of ['today','session','circle']){
   await page.goto(`http://localhost:3256/${name}.html`); await page.waitForTimeout(1300);
   await page.screenshot({path:`${out}/background-${name}-desktop.png`});
   const op=await page.evaluate(()=>getComputedStyle(document.querySelector('.page-hero'),'::before').opacity);
   console.log(name,'bg opacity',op);
   if(parseFloat(op)<0.4) throw new Error(name+' background still faint');
 }
 if(parseFloat(landingOpacity)<0.25) throw new Error('landing background still faint');
 console.log('landing bg opacity',landingOpacity);
 await page.setViewportSize({width:412,height:915});
 await page.goto('http://localhost:3256/today.html'); await page.waitForTimeout(1300);
 await page.screenshot({path:`${out}/background-today-mobile.png`});
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 if(overflow>0) throw new Error('mobile overflow');
 if(errors.length) throw new Error(errors.join('; '));
 console.log('Backgrounds drive pass');
}finally{await browser.close();srv.kill();}
