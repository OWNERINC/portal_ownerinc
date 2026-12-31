import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';
const { chromium } = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH)).href);
const out = resolve('output/playwright/birthday');
await mkdir(out,{recursive:true});
const server=spawn(process.execPath,['tests/visual/serve-conecta.mjs'],{env:{...process.env,PORT:'0'}});
let browser;
try {
  const [line]=await once(server.stdout,'data');
  const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1366,height:900}}); page.setDefaultTimeout(8000); page.on('pageerror', e=>console.log('PAGEERROR',e.message)); page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
  const legacy={id:'legacy',template:'aniversariante',name:'Historico',values:{titulo:'Nome do colaborador',data:'30/12'}};
  let image;
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) { if(['unpkg.com','cdnjs.cloudflare.com'].includes(url.hostname)) {try {const response=await fetch(url); return route.fulfill({contentType:'text/javascript',body:Buffer.from(await response.arrayBuffer()),headers:{'Access-Control-Allow-Origin':'*'}});}catch{}} return route.abort(); }
    if(url.pathname==='/js/auth.js'){
      const response=await route.fetch();
      const script=(await response.text()).replace(/export async function fetchAPIAsset\(\) \{[^}]*\}/,'export async function fetchAPIAsset(path) { return URL.createObjectURL(await (await fetch(path)).blob()); }');
      return route.fulfill({response,body:script});
    }
    if(url.pathname==='/api/autocard/media') return route.fulfill({json:{id:'fixture-media'}});
    if(url.pathname==='/api/autocard/media/fixture-media') return route.fulfill({contentType:'image/png',body:image});
    if(url.pathname.startsWith('/api/autocard/cards')) return route.fulfill({json:url.pathname.endsWith('/legacy')?legacy:[legacy],headers:{'X-Total-Count':'1'}});
    return route.continue();
  });
  page.on('dialog',d=>d.accept());
  await page.goto(origin+'/autocard.html'); await page.waitForTimeout(1000); console.log(await page.title(), page.url(), (await page.locator('body').innerText()).slice(0,400));
  await page.locator('#templateGallery [data-template="aniversariante"]').click();
  await page.locator('#field-titulo').fill('Nome do colaborador');
  await page.locator('#field-data').fill('3012');
  image=Buffer.from(await page.evaluate(()=>{
     const c=document.createElement('canvas');c.width=c.height=600;const g=c.getContext('2d');
     g.fillStyle='#d5c9b8';g.fillRect(0,0,600,600);
     g.fillStyle='#887968';g.beginPath();g.arc(300,220,100,0,Math.PI*2);g.fill();
     g.beginPath();g.ellipse(300,565,220,220,0,0,Math.PI*2);g.fill();
     return c.toDataURL('image/png').split(',')[1];
  }), 'base64');
  await page.locator('#imageInput').setInputFiles({name:'placeholder.png',mimeType:'image/png',buffer:image});
  await page.locator('.birthday-photo img').waitFor();
  await page.locator('#cropDialog').waitFor();
  const apply=page.locator('#cropApplyButton');
  if(await apply.count()) await apply.click(); else await page.locator('#cropDialog button').filter({hasText:'Aplicar'}).click();
  await page.evaluate(()=>document.fonts.ready);
  const canvas=page.locator('#cardCanvas');
  const measure=()=>canvas.evaluate(el=>{
    const box=s=>el.querySelector(s).getBoundingClientRect().toJSON(), font=s=>getComputedStyle(el.querySelector(s));
    return {canvas:el.getBoundingClientRect().toJSON(),kicker:box('.card-kicker'),photo:box('.birthday-photo'),name:box('h2'),date:box('.birthday-date'),footer:box('.card-footer'),logo:box('.card-footer img'),nameFont:font('h2').fontFamily,dateFont:font('.birthday-date').fontFamily,nameWeight:font('h2').fontWeight,dateWeight:font('.birthday-date').fontWeight,kickerJustify:font('.card-kicker').justifyContent,overflow:document.querySelector('#contentOverflow').dataset.overflow};
  });
  const verify=m=>{
    assert.ok(Math.abs(m.logo.x+m.logo.width/2-(m.canvas.x+m.canvas.width/2))<=1,'Logo must be centered on the card');assert.equal(m.kickerJustify,'center'); assert.equal(m.nameFont,m.dateFont);assert.equal(m.nameWeight,m.dateWeight);
    assert.ok(m.photo.width/m.canvas.width>.55);assert.ok(Math.abs(m.photo.width-m.photo.height)<1);
    assert.ok(m.date.top>=m.name.bottom && m.date.bottom<m.footer.top);assert.equal(m.overflow,'false');
  };
  const desktop=await measure();verify(desktop);await canvas.screenshot({path:resolve(out,'aniversariante-desktop.png')});
  const pending=page.waitForEvent('download'); await page.locator('#exportButton').click();
  const downloaded=await pending, target=resolve(out,'aniversariante-logo-centralizada-1080x1350.png'); await downloaded.saveAs(target);
  const png=await readFile(target); assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1080,1350]);
  for (const size of ['small','large','medium']) {await page.locator('[data-size="'+size+'"]').click();await page.waitForTimeout(100);}
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);const mobile=await measure();verify(mobile);await canvas.screenshot({path:resolve(out,'aniversariante-mobile.png')});
  await page.locator('[data-tab="saved"]').click();await page.locator('[data-edit="legacy"]').click();
  await page.locator('.birthday:not(.birthday-centered)').waitFor();
  assert.equal(await page.locator('.birthday .card-kicker span').textContent(),'30/12');
  assert.ok(await canvas.evaluate(el=>Math.abs(el.offsetWidth-el.offsetHeight)<=1));
  assert.ok(await canvas.evaluate(el=>{const footer=el.querySelector('.card-footer'), logo=footer.querySelector('img'); const a=footer.getBoundingClientRect(),b=logo.getBoundingClientRect(); return Math.abs(a.right-b.right)<=1;}),'Historical logo must stay right-aligned');
  console.log(JSON.stringify({desktop,mobile,legacy:'preserved'},null,2));
} finally {await browser?.close();server.kill();}
