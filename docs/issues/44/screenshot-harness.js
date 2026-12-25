// usage: xvfb-run -a -s "-screen 0 1600x3000x24" node screenshot-harness.js <repo> <outDir> <prefix> <ui-light|ui-dark>
// Opens Preferences > AI Assistant with the omp CLI transport (a stub binary), expands the
// advanced RAG settings, runs Test connection and screenshots the tab.
const fs = require('fs');
const os = require('os');
const path = require('path');

const [REPO, outArg, prefix, theme] = process.argv.slice(2);
const { _electron: electron } = require(path.join(REPO, 'node_modules/playwright'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const outDir = path.resolve(outArg);
  fs.mkdirSync(outDir, { recursive: true });
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-smoke-'));
  const stub = path.join(configDir, 'omp');
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
if (process.argv[2] === 'models') { process.stdout.write('{"models":[{"kind":"chat","selector":"anthropic/claude-sonnet-5-5"}]}'); process.exit(0); }
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write(JSON.stringify({type:'message_update',assistantMessageEvent:{type:'text_delta',contentIndex:0,delta:'OK'}}) + '\\n' + JSON.stringify({type:'message_end',message:{role:'assistant',content:[{type:'text',text:'OK'}],stopReason:'stop'}}) + '\\n'));
`,
    { mode: 0o755 }
  );
  const CONFIG = {
    '*': {
      core: {
        theme,
        whatsNew: { seen: '2.0' },
        tutorial: { seen: ['ActivityListButton','CalendarNavRailItem','GrammarCheckToggle','LinkTrackingButton','ModeToggle','OpenTrackingButton','SendLaterButton','SendRemindersComposerButton','SendRemindersPopoverButton','ThreadSearchBar','ToolbarSnooze','ViewsHomeNavRailItem'] },
      },
      'ai-assistant': {
        enabled: true,
        privacyAccepted: true,
        provider: 'omp-cli',
        ompCli: { path: stub },
        webSearch: { enabled: true, provider: 'brave', url: 'https://api.search.brave.com/res/v1/web/search' },
        rag: { mode: 'custom' },
        knowledgeBase: { enabled: true },
        embeddings: { backend: 'server', serverUrl: 'http://127.0.0.1:9' },
      },
      accounts: [
        {
          id: 'smokecheck1', name: 'Smoke Check', emailAddress: 'smoke@example.invalid', provider: 'imap', label: 'smoke@example.invalid', aliases: [],
          settings: { imap_host: 'imap.example.invalid', imap_port: 993, imap_username: 'smoke', imap_security: 'SSL / TLS', smtp_host: 'smtp.example.invalid', smtp_port: 465, smtp_username: 'smoke', smtp_security: 'SSL / TLS' },
        },
      ],
    },
  };
  fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify(CONFIG, null, 2));
  let app;
  try {
    app = await electron.launch({
      args: [path.join(REPO, 'app'), '--enable-logging', '--dev', '--config-dir-path', configDir, '--ozone-platform=x11', '--no-sandbox', '--disable-gpu'],
      env: { ...process.env, PLAYWRIGHT: '1' },
      timeout: 60000,
    });
    app.process().stdout.on('data', () => {});
    app.process().stderr.on('data', () => {});
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 0;
      dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
      dialog.showErrorBox = () => {};
    });
    let win;
    for (let t = Date.now(); Date.now() - t < 60000 && !win; ) {
      win = app.windows().find((p) => {
        const u = decodeURIComponent(p.url());
        return u.includes('loadSettings') && u.includes('"windowType":"default"');
      });
      if (!win) await sleep(500);
    }
    if (!win) { console.log(app.windows().map((p) => p.url())); throw new Error('no main window'); }
    win.on('dialog', (d) => d.dismiss().catch(() => {}));
    await win.locator('.column-RootSidebar').waitFor({ timeout: 30000 });
    await app.evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) w.setBounds({ x: 0, y: 0, width: 1300, height: 2900 });
    });
    await sleep(2000);
    await win.evaluate(() => {
      const { Actions } = $m;
      Actions.openPreferences();
      Actions.switchPreferencesTab('AIAssistant');
    });
    await win.locator('.container-ai-assistant').waitFor({ timeout: 20000 });
    await sleep(1500);
    // The advanced section is either a <details> or a button, depending on the build captured.
    const advanced = win.locator('.container-ai-assistant button', { hasText: 'Show advanced settings' });
    if (await advanced.count()) await advanced.click();
    else await win.evaluate(() => document.querySelectorAll('.container-ai-assistant details').forEach((d) => (d.open = true)));
    await win.locator('.container-ai-assistant button.btn', { hasText: 'Test connection' }).click();
    await sleep(3000);
    await win.mouse.move(1, 1);
    const box = win.locator('.container-ai-assistant').first();
    await box.screenshot({ path: path.join(outDir, `${prefix}-${theme}.png`) });
    // The auto-tune mode is a second shot of the same tab.
    const autoTune = win.locator('.ai-rag-mode-selector button', { hasText: 'Auto-tune' });
    if (await autoTune.count()) {
      await autoTune.click();
      await sleep(1500);
      await win.mouse.move(1, 1);
      await box.screenshot({ path: path.join(outDir, `${prefix}-${theme}-autotune.png`) });
    }
    const probe = await win.evaluate(() => {
      const out = {};
      const root = document.querySelector('.container-ai-assistant');
      const sizes = {};
      root.querySelectorAll('*').forEach((e) => {
        if (!e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return;
        const px = getComputedStyle(e).fontSize;
        sizes[px] = (sizes[px] || 0) + 1;
      });
      out.fontSizeHistogram = sizes;
      const hint = document.querySelector('.settings-row-hint');
      out.preferencesHintFontSize = hint ? getComputedStyle(hint).fontSize : null;
      out.inlineStyleCount = root.querySelectorAll('[style]').length;
      out.text = root.innerText.match(/[\u2014\u2013\u2713\u21ba\u2248\u2192]/g);
      out.testResult = (document.querySelector('.ai-prefs-test-result') || {}).textContent || null;
      return out;
    });
    fs.writeFileSync(path.join(outDir, `${prefix}-${theme}-probe.json`), JSON.stringify(probe, null, 2));
    console.log('screenshot ok', theme, JSON.stringify(probe));
  } finally {
    if (app) await app.close().catch(() => {});
    fs.rmSync(configDir, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
