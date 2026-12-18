const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { sync, assist } = require('./bcp.cjs');
const { bcpLogin } = require('./vault-credentials.cjs');

test('Vaultwarden y teclado simulado, sin envío ni conexión al banco', async t => {
  const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge', chromiumSandbox: true } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  const origin = 'https://loginunico.viabcp.com';
  const login = { username: '0006000000000000', password: '021302', uris: [{ uri: origin }] };
  assert.throws(() => bcpLogin({ login: { ...login, uris: [{ uri: origin + '.invalid' }] } }));
  assert.throws(() => bcpLogin({ login: { ...login, password: 'abc' } }));
  const fixture = bcpLogin({ login });
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <input aria-label="Número de tarjeta" value="0006">
    <button onclick="document.querySelector('section').hidden=false">Continuar</button>
    <section hidden><p>Clave de 6 dígitos</p>
    ${[9,2,5,4,1,7,0,8,3,6].map(n=>`<button onclick="document.title+=this.innerText">${n}</button>`).join('')}
    <button onclick="document.title='enviado'">Ingresar</button></section>` }));
  await page.goto(origin + '.invalid');
  await assert.rejects(assist(page, fixture), /portal/);
  assert.equal(await page.locator('input').inputValue(), '0006');
  await page.goto(origin);
  await assist(page, fixture);
  assert.equal(await page.title(), fixture.pin);
  assert.equal(await page.locator('input').inputValue(), fixture.card);
  await page.reload();
  await assist(page, fixture, true);
  assert.equal(await page.title(), 'enviado');
  await page.reload();
  await page.getByRole('button',{name:'Continuar'}).click();
  await page.getByRole('button',{name:'7'}).evaluate(el=>el.disabled=true);
  await assist(page, fixture);
  assert.equal(await page.title(), '');
});

test('cinco cuentas, corte por sesión, reanudación y repeticiones legítimas', async t => {
  const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge', chromiumSandbox: true } : {});
  t.after(() => browser.close());
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bcp-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'test.json');
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(2500);
  await page.setContent(`<p id="timer">Tu sesión expira en: 7:15</p><main></main>
    <script>
    const main=document.querySelector('main');
    const row = values => '<div>'+values.map(v=>'<div>'+v+'</div>').join('')+'</div>';
    const table = rows => '<div class="cols-center-container">'+rows.map(row).join('')+'</div>';
    const id = i => '000-0000000-0-0'+i;
    function list() {
      main.innerHTML='<button role="tab">Cuentas</button>'+table([['','CUENTA','','','MONEDA'],
        ...[1,2,3,4,5].map(i=>['<button onclick="detail('+i+')"><span>Ver detalle</span></button>',
        id(i)+' ASOCIACION MUSEO DE ARTE DE LIMA','','',i===2?'Dólares':'Soles'])]);
    }
    function detail(i) {
      const r=['','10/12/2026','-','Prueba','0001','1.00','-'];
      main.innerHTML='<button onclick="list()">Volver</button><p>Ahorro '+id(i)+'</p><h3>Últimos movimientos</h3><p>2 movimiento(s)</p>'+
        table([['','FECHA','FECHA VALUTA','DESCRIPCIÓN','N° DE OPERACIÓN','MONTO','AGENCIA'],r,r]);
      if(i===3 && !window.resume) timer.innerText='Tu sesión expira en: 0:58';
    }
    list();
    </script>`);
  const read = () => JSON.parse(fs.readFileSync(file,'utf8'));
  await assert.rejects(sync(page,file,()=>{}), /sesion/);
  assert.equal(read().rows.length,4);
  for (const expected of [6,0]) {
    await page.evaluate(()=>{window.resume=true; timer.innerText='Tu sesión expira en: 6:00'; list()});
    let last;
    await sync(page,file,msg=>last=msg);
    assert.deepEqual(last,{done:5,added:expected});
    assert.equal(read().rows.length,10);
    assert.equal(Object.keys(read().accounts).length,5);
    assert.ok(!fs.readFileSync(file,'utf8').includes('000-0000000'));
  }
  await page.evaluate(() => list());
  const accounts = new Set();
  await sync(page, undefined, () => {}, async batch => {
    accounts.add(batch.accountHash);
    assert.equal(batch.rows.length, 2);
    assert.notEqual(batch.rows[0].id, batch.rows[1].id);
    assert.equal(batch.rows[0].account, batch.account.suffix);
    assert.ok(!JSON.stringify(batch).includes('000-0000000'));
    return 2;
  });
  assert.equal(accounts.size, 5);
});
