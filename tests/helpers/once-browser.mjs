import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Local app with the production page module and router. Substitute Firebase and
// the profile fixture only. Never allow a browser request outside this loopback.
export async function exerciseOnceBrowser(app) {
  const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH));
  const server = await new Promise(resolve => {
    const s = app.listen(0,'127.0.0.1',()=>resolve(s));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath:process.env.CHROME_PATH || undefined });
    const context = await browser.newContext({ viewport:{width:390,height:844}, reducedMotion:'reduce', serviceWorkers:'block' });
    const page = await context.newPage(), errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',response=>{
      if (response.url().startsWith(`${origin}/api/`) && response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });
    await context.route('**/*', route=>{
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === '/js/firebase-config.js') return route.fulfill({
        contentType:'application/javascript',body:`export const auth={currentUser:{uid:'admin',getIdToken:async()=>'fixture'},
          authStateReady:async()=>{},app:{name:'fixture',options:{apiKey:'fixture'}}};`,
      });
      if (url.origin === 'https://www.gstatic.com' && url.pathname.endsWith('/firebase-auth.js')) return route.fulfill({
        contentType:'application/javascript',headers:{'Access-Control-Allow-Origin':'*'},
        body:`export function onAuthStateChanged(auth,cb){queueMicrotask(()=>cb(auth.currentUser));return ()=>{};}
          export async function signOut(){} export async function updateProfile(){}`,
      });
      if (url.origin !== origin) return route.abort();
      return route.continue({headers:{...route.request().headers(),'test-user':'admin'}});
    });
    await page.goto(`${origin}/reminders.html`);
    await page.getByText('Enviar e-mail uma única vez',{exact:true}).click();
    const reviewed = [];
    const titles = {announcement:'Encontro de boas-vindas', opportunities:'Oportunidades na Ownerinc', deadline:'Prazo para o encontro', plain:'Aviso da equipe'};
    for (const [model,title] of Object.entries(titles)) {
      await page.getByLabel('Modelo de e-mail').selectOption(model);
      if (model === 'deadline') {
        await page.getByLabel('Prazo da ação (data e hora em São Paulo)').fill('2099-04-19T16:30');
        await page.getByLabel('Quando enviar').selectOption('scheduled');
        await page.locator('#once-time').fill('2099-04-18T11:00');
      }
      await page.getByLabel('Assunto',{exact:true}).fill(title);
      await page.getByLabel('Mensagem',{exact:true}).fill('Informações para a equipe de teste.\nSegunda linha: materiais & orientações.');
      await page.getByLabel('Buscar pessoa ou cargo').fill('ana');
      await page.getByRole('button',{name:'Buscar',exact:true}).click();
      await page.getByRole('button',{name:/Adicionar ana/i}).click();
      const preview = page.waitForResponse(r => r.url().endsWith('/once/preview'));
      await page.getByRole('button',{name:'Revisar envio'}).click();
      const data = await (await preview).json();
      reviewed.push({...data,model});
      await page.getByRole('heading',{name:'Confirmar envio'}).waitFor();
      assert.match(await page.locator('#once-schedule').innerText(),model === 'deadline' ? /2099.*1 destinatário/ : /Agora.*1 destinatário/);
      assert.match(await page.locator('#once-recipients').innerText(),/ana@example.invalid/);
      for (const width of [390,1366]) await inspectPreview(page,context,model,width,data);
      await page.getByRole('button',{name:'Confirmar e enfileirar'}).click();
      await page.getByText(/Envio enfileirado\. Consulte/).waitFor();
    }
    assert.deepEqual(errors,[]);
    return reviewed;
  } finally {
    await browser?.close(); server.closeAllConnections?.();
    await new Promise(resolve=>server.close(resolve));
  }
}

async function inspectPreview(page,context,model,width,data) {
  await page.setViewportSize({width,height:844});
  // Let the persistent shell finish its sidebar transition on breakpoint changes.
  await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth,null,{timeout:3000});
  if (model !== 'plain') {
    const frame = page.frameLocator('#once-frame');
    const logo = frame.getByAltText('Conecta Ownerinc');
    await logo.waitFor();
    assert.ok(await logo.evaluate(n=>n.complete && n.naturalWidth>0));
    assert.equal(await logo.evaluate(n=>n.offsetWidth),width===390?170:196);
    assert.equal(await frame.locator('body').evaluate(n=>n.scrollWidth>innerWidth),false);
    assert.match(await frame.locator('body').innerText(),/Segunda linha/);
    if (model === 'deadline') assert.match(await frame.locator('body').innerText(),/19\/04\/2099 às 16:30/);
  } else assert.match(await page.locator('#once-plain').innerText(),/Ver no Conecta:/);
  const output = process.env.ONCE_VISUAL_OUTPUT;
  if (!output) return;
  await mkdir(output,{recursive:true});
  await page.bringToFront();
  await page.locator('#once-summary').evaluate(n=>n.scrollIntoView({block:'start',behavior:'instant'}));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await page.screenshot({path:join(output,`${model}-${width}.png`)});
  if (model !== 'plain') {
    const mail = await context.newPage();
    const mailWidth = width===390 ? 375 : 600;
    await mail.setViewportSize({width:mailWidth,height:600});
    await mail.setContent(data.content.html);
    await mail.locator('body > table').screenshot({path:join(output,`${model}-mail-${mailWidth}.png`)});
    await mail.close();
  }
}
