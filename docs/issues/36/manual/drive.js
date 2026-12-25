// usage: node drive.js <steps.js>   (steps.js exports async (ctx) => {})
const fs = require('fs');
const os = require('os');
const path = require('path');
const REPO = '/run/media/anscodelab/DATA/GenericWork/ms-issue-36';
const { _electron: electron } = require(path.join(REPO, 'node_modules/playwright'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CONFIG = {
  '*': {
    accounts: [{
      id: 'smokecheck1', name: 'Smoke Check', emailAddress: 'smoke@example.invalid', provider: 'imap',
      label: 'smoke@example.invalid', aliases: [],
      settings: { imap_host: 'imap.example.invalid', imap_port: 993, imap_username: 'smoke', imap_security: 'SSL / TLS',
        smtp_host: 'smtp.example.invalid', smtp_port: 465, smtp_username: 'smoke', smtp_security: 'SSL / TLS' },
    }],
    'ai-assistant': { enabled: true, provider: 'api', endpoint: 'http://127.0.0.1:18436/v1', model: 'stub', privacyNoticeAccepted: true },
    env: 'production',
    core: { theme: process.env.THEME || 'ui-light', whatsNew: { seen: '2.0' } },
  },
};

async function main() {
  const stepsFile = process.argv[2];
  const out = '/tmp/ms36/app/shots';
  fs.mkdirSync(out, { recursive: true });
  const configDir = process.env.CFG || '/tmp/ms36/app/cfg';
  fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify(CONFIG, null, 2));
  const app = await electron.launch({
    args: [path.join(REPO, 'app'), '--enable-logging', '--dev', '--config-dir-path', configDir, '--ozone-platform=x11'],
    env: { ...process.env, PLAYWRIGHT: '1' },
    timeout: 90000,
  });
  app.process().stdout.on('data', (d) => process.stdout.write('[app] ' + d));
  app.process().stderr.on('data', (d) => process.stdout.write('[app] ' + d));
  try {
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 0;
      dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
      dialog.showErrorBox = () => {};
    });
    app.context().on('page', (pg) => pg.on('dialog', (d) => { console.log('[dialog]', d.message().slice(0, 200)); d.dismiss().catch(() => {}); }));
    const typeOf = (p) => { const u = decodeURIComponent(p.url()); const m = /"windowType":"(\w+)"/.exec(u); return m && m[1]; };
    const find = async (type, timeout = 60000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        const w = app.windows().find((p) => typeOf(p) === type);
        if (w) return w;
        await sleep(300);
      }
      throw new Error('no ' + type + ' window');
    };
    const main = await find('default');
    main.on('console', (m) => { if (['error','warning'].includes(m.type()) && !/devtools|DevTools/.test(m.text())) console.log('[main console]', m.text().slice(0, 400)); });
    await main.locator('.column-RootSidebar').waitFor({ timeout: 40000 });
    const ctx = { app, main, find, out, sleep, shot: async (page, name, sel) => {
      const f = path.join(out, name + '.png');
      await (sel ? page.locator(sel).first() : page).screenshot({ path: f });
      console.log('shot', f);
    } };
    await require(path.resolve(stepsFile))(ctx);
  } finally {
    await app.close().catch(() => {});
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
