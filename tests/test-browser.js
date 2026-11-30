const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { doc, setDoc } = require('firebase/firestore');
const { collections } = require('../data');

const firebaseDirectory = path.dirname(require.resolve('firebase/package.json'));
const root = path.resolve('dist');
const contentTypes = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.jpeg': 'image/jpeg' };
const spectator = { sub: 'browser-spectator', email: 'spectator@example.test', name: 'Espectadora', email_verified: true };
const organizer = { sub: 'browser-organizer', email: 'organizer@example.test', name: 'Organizador', email_verified: true };

function serve(request, response) {
  const url = new URL(request.url, 'http://127.0.0.1');
  const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  const type = contentTypes[path.extname(file)];
  if (!file.startsWith(root + path.sep) || !type || !fs.existsSync(file)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(file).pipe(response);
}

async function openPage(context, url) {
  const page = await context.newPage();
  await page.route('https://www.gstatic.com/firebasejs/**', route => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    return route.fulfill({ path: path.join(firebaseDirectory, file), contentType: 'text/javascript' });
  });
  await page.goto(url);
  await page.locator('#splash').waitFor({ state: 'hidden' });
  return page;
}

async function login(page, profile) {
  await page.waitForFunction(() => window.firebase?.apps?.length === 1);
  return page.evaluate(async profile => {
    const credential = firebase.auth.GoogleAuthProvider.credential(JSON.stringify(profile));
    const result = await firebase.auth().signInWithCredential(credential);
    return result.user.uid;
  }, profile);
}

async function navigate(page, section) {
  await page.locator('#main-nav [data-page="' + section + '"]').click();
}

async function addTeam(page, name, player, number, withPhoto = false) {
  await page.getByRole('button', { name: '+ Nova equipe', exact: true }).click();
  const dialog = page.locator('#team-dialog');
  await dialog.getByLabel('Nome da equipe *', { exact: true }).fill(name);
  await dialog.getByLabel('Nome', { exact: true }).fill(player);
  await dialog.getByLabel('Nº', { exact: true }).fill(String(number));
  if (withPhoto) {
    const url = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 200;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#681322';
      ctx.fillRect(0, 0, 200, 200);
      return canvas.toDataURL('image/png');
    });
    await dialog.getByLabel('Foto', { exact: true }).setInputFiles({
      name: 'jogadora.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64')
    });
  }
  await dialog.getByRole('button', { name: 'Salvar equipe' }).click();
  await dialog.waitFor({ state: 'hidden' });
}

test('gestão, migração, histórico e sincronização entre sessões desktop e celular', { timeout: 120000 }, async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Use o emulador local.');
  const server = http.createServer(serve);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const testEnvironment = await initializeTestEnvironment({
    projectId: 'demo-sea-mcm', firestore: { host: '127.0.0.1', port: 8080 }
  });
  const browser = await chromium.launch({ channel: process.env.SEA_BROWSER_CHANNEL || undefined, headless: true });
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/?emulator=1';
    const desktop = await browser.newContext();
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const runId = Date.now().toString(36);
    await desktop.addInitScript(runId => {
      if (!localStorage.getItem('sea-mcm-data-v4')) {
        localStorage.setItem('sea-mcm-data-v4', JSON.stringify([
          { id: 'legado-' + runId, name: 'Campeonato antigo', sport: 'futsal', teams: [], matches: [] }
        ]));
      }
    }, runId);
    const panel = await openPage(desktop, url);
    panel.on('dialog', dialog => dialog.accept());
    await panel.getByRole('button', { name: /Continuar como visitante/ }).click();
    await panel.getByRole('heading', { name: 'Campeonato antigo', exact: false }).waitFor();
    assert.equal(await panel.locator('#main-nav [data-page="administracao"]').isVisible(), false);

    const uid = await login(panel, organizer);
    await testEnvironment.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), collections.admins, uid), { active: true });
    });
    await panel.locator('#main-nav [data-page="administracao"]').waitFor();
    await navigate(panel, 'administracao');
    await panel.getByRole('button', { name: 'Migrar dados deste navegador' }).click();
    await panel.getByText(/1 campeonato\(s\) importado/).waitFor();
    await panel.getByRole('button', { name: 'Migrar dados deste navegador' }).click();
    await panel.getByText(/1 já existente/).waitFor();
    assert.equal(await panel.evaluate(() => JSON.parse(localStorage.getItem('sea-mcm-data-v4')).length), 1);

    const competition = 'Copa ' + runId;
    await panel.getByRole('button', { name: '+ Criar campeonato', exact: true }).click();
    const compDialog = panel.locator('#comp-dialog');
    await compDialog.getByLabel('Nome do campeonato *', { exact: true }).fill(competition);
    await compDialog.locator('select[name="format"]').selectOption('mata-mata');
    await compDialog.getByRole('button', { name: 'Salvar campeonato' }).click();
    await compDialog.waitFor({ state: 'hidden' });
    await panel.locator('.competition-card').filter({ hasText: competition }).getByRole('button', { name: 'Abrir' }).click();
    await addTeam(panel, 'Azul', 'Ana', 9, true);
    await addTeam(panel, 'Bordô', 'Bia', 10);
    await panel.locator('.team-entry').filter({ hasText: 'Azul' }).getByRole('button', { name: 'Editar' }).click();
    await panel.locator('#team-dialog').getByLabel('Turma').fill('2º A');
    await panel.locator('#team-dialog').getByRole('button', { name: 'Salvar equipe' }).click();
    await panel.locator('#team-dialog').waitFor({ state: 'hidden' });
    await panel.locator('.team-entry').filter({ hasText: 'Azul' }).getByText(/2º A/).waitFor();
    const image = panel.locator('.player-chip img').first();
    await image.waitFor();
    assert.match(await image.getAttribute('src'), /^data:image\/jpeg;base64,/);

    const viewer = await openPage(mobile, url);
    await login(viewer, spectator);
    await viewer.getByText('Sincronizado', { exact: true }).waitFor();
    await navigate(viewer, 'equipes');
    await viewer.locator('.team-entry').filter({ hasText: competition }).getByRole('heading', { name: 'Azul', exact: true }).waitFor();
    assert.equal(await viewer.locator('#main-nav [data-page="administracao"]').isVisible(), false);

    await panel.locator('[data-tab="partidas"]').click();
    await panel.getByRole('button', { name: '+ Partida', exact: true }).click();
    const form = panel.locator('#match-form');
    await form.getByLabel('Estado da partida').selectOption('live');
    await form.getByLabel('Placar A *', { exact: true }).fill('0');
    await form.getByLabel('Placar B *', { exact: true }).fill('0');
    await form.getByRole('button', { name: 'Salvar partida' }).click();
    await panel.locator('#match-dialog').waitFor({ state: 'hidden' });
    await panel.getByRole('button', { name: 'Detalhes' }).click();
    const detail = panel.locator('#match-detail');
    await detail.locator('#goal-form select').selectOption({ label: '#9 · Ana · Azul' });
    await detail.getByLabel('Minuto (opcional)').fill('5');
    await detail.getByRole('button', { name: 'Registrar gol' }).click();
    await detail.getByText('Placar · 1 : 0').waitFor();
    await detail.locator('#goal-form select').selectOption({ label: '#10 · Bia · Bordô' });
    await detail.getByRole('button', { name: 'Registrar gol' }).click();
    await detail.getByText('Placar · 1 : 1').waitFor();
    await detail.getByRole('button', { name: 'Fechar detalhes' }).click();

    await panel.getByRole('button', { name: 'Corrigir' }).click();
    await form.getByLabel('Estado da partida').selectOption('finished');
    await form.getByRole('button', { name: 'Salvar partida' }).click();
    await panel.locator('#match-dialog').waitFor({ state: 'hidden' });
    await panel.getByRole('button', { name: 'Detalhes' }).click();

    for (let round = 1; round <= 3; round++) {
      await detail.getByRole('button', { name: 'Registrar cobrança' }).click();
      const converted = detail.locator('#penalty-log li').nth((round - 1) * 2);
      await converted.waitFor();
      assert.match(await converted.textContent(), /Convertida/);
      await detail.locator('select[name="result"]').selectOption('missed');
      await detail.getByRole('button', { name: 'Registrar cobrança' }).click();
      const missed = detail.locator('#penalty-log li').nth(round * 2 - 1);
      await missed.waitFor();
      assert.match(await missed.textContent(), /Perdida/);
    }
    await detail.getByText(/Vitória de Azul/).waitFor();
    assert.equal(await detail.getByRole('button', { name: 'Registrar cobrança' }).isVisible(), false);
    await detail.getByRole('button', { name: 'Fechar detalhes' }).click();
    await panel.locator('[data-tab="artilharia"]').click();
    await panel.locator('tr').filter({ hasText: 'Ana' }).getByText('1', { exact: true }).waitFor();
    await panel.locator('[data-tab="chaveamento"]').click();
    await panel.getByRole('button', { name: 'Avançar fase' }).click();
    await panel.getByText('Campeão: Azul').waitFor();

    await navigate(viewer, 'historico');
    const mobileMatch = viewer.locator('.match-card').filter({ hasText: competition });
    await mobileMatch.getByText(/Pênaltis 3 : 0/).waitFor();
    await mobileMatch.getByRole('button', { name: 'Detalhes' }).click();
    assert.equal(await viewer.locator('#match-detail #penalty-log li').count(), 6);
    assert.equal(await viewer.locator('#goal-form').isVisible(), false);
    assert.equal(await viewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

    const popupContext = await browser.newContext();
    const googlePage = await openPage(popupContext, url);
    await googlePage.waitForFunction(() => window.firebase?.apps?.length === 1);
    const popupPending = googlePage.waitForEvent('popup', { timeout: 10000 });
    await googlePage.getByRole('button', { name: /Continuar com o Google/ }).click();
    const popup = await popupPending;
    await popup.getByText(spectator.email, { exact: true }).click({ timeout: 10000 }).catch(async err => {
      throw new Error('Login do emulador: ' + (await popup.locator('body').innerText().catch(() => 'janela fechada')), { cause: err });
    });
    await googlePage.getByText('Sincronizado', { exact: true }).waitFor();
    assert.equal(await googlePage.locator('#account-role').textContent(), 'Público');
    await popupContext.close();

    await panel.reload();
    await panel.locator('#main-nav [data-page="administracao"]').waitFor();
    await testEnvironment.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), collections.admins, uid), { active: false });
    });
    await panel.locator('#main-nav [data-page="administracao"]').waitFor({ state: 'hidden' });
  } finally {
    await browser.close();
    await testEnvironment.cleanup();
    await new Promise(resolve => server.close(resolve));
  }
});
