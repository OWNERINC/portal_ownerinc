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
    const context = await browser.newContext({ viewport:{width:390,height:844}, serviceWorkers:'block' });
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
    await page.getByLabel('Assunto',{exact:true}).fill('Aviso do navegador');
    await page.getByLabel('Mensagem',{exact:true}).fill('Somente para Ana.');
    await page.getByLabel('Buscar pessoa ou cargo').fill('ana');
    await page.getByRole('button',{name:'Buscar',exact:true}).click();
    await page.getByRole('button',{name:/Adicionar ana/i}).click();
    await page.getByRole('button',{name:'Revisar envio'}).click();
    await page.getByRole('heading',{name:'Confirmar envio'}).waitFor();
    assert.match(await page.locator('#once-schedule').innerText(),/Agora.*1 destinatário/);
    assert.match(await page.locator('#once-recipients').innerText(),/ana@example.invalid/);
    for (const width of [390,1366]) {
      await page.setViewportSize({width,height:844});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      if (process.env.ONCE_VISUAL_OUTPUT) {
        await mkdir(process.env.ONCE_VISUAL_OUTPUT,{recursive:true});
        await page.locator('#once-review').screenshot({path:join(process.env.ONCE_VISUAL_OUTPUT,`review-${width}.png`)});
      }
    }
    await page.getByRole('button',{name:'Confirmar e enfileirar'}).click();
    await page.getByText(/Envio enfileirado\. Consulte/).waitFor();
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close(); server.closeAllConnections?.();
    await new Promise(resolve=>server.close(resolve));
  }
}
