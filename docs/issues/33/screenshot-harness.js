// usage: node smoke.js <repo> <outDir> <prefix> <theme: ui-light|ui-dark|...>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const [REPO, outArg, prefix, theme] = process.argv.slice(2);
const { _electron: electron } = require(path.join(REPO, 'node_modules/playwright'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SESSION = 'seed-session-1';
const CONFIG = {
  '*': {
    core: { theme, whatsNew: { seen: '2.0' } },
    'ai-assistant': {
      enabled: true,
      currentSession: SESSION,
      panel: { open: true },
      privacyAccepted: true,
    },
    accounts: [
      {
        id: 'smokecheck1',
        name: 'Smoke Check',
        emailAddress: 'smoke@example.invalid',
        provider: 'imap',
        label: 'smoke@example.invalid',
        aliases: [],
        settings: {
          imap_host: 'imap.example.invalid', imap_port: 993, imap_username: 'smoke', imap_security: 'SSL / TLS',
          smtp_host: 'smtp.example.invalid', smtp_port: 465, smtp_username: 'smoke', smtp_security: 'SSL / TLS',
        },
      },
    ],
  },
};

const TURNS = [
  ['user', 'Summarize the key points of this thread and tell me what I need to do before Friday.'],
  [
    'assistant',
    'The thread covers the Q3 budget review. Finance has asked every team lead to confirm their headcount forecast and flag any spend that moves out of Q3.\n\nHere is what needs your attention:\n\n1. Confirm the headcount forecast for your team by **Thursday 5pm**.\n2. Flag any contract renewals that slip into Q4.\n3. Reply to Dana with the cost centre codes you want to keep.\n\nDana also mentioned that late submissions will be rolled into the next cycle, so it is worth replying early rather than waiting for the meeting.',
  ],
  ['user', 'Draft a short reply to Dana confirming I will send the forecast on Thursday.'],
  [
    'assistant',
    'Here is a draft you can use:\n\nHi Dana,\n\nThanks for the summary. I will send the headcount forecast and the list of renewals that move into Q4 by Thursday 5pm. I will keep our existing cost centre codes unless you tell me otherwise.\n\nBest regards',
  ],
];

(async () => {
  const outDir = path.resolve(outArg);
  fs.mkdirSync(outDir, { recursive: true });
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mailspring-smoke-'));
  fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify(CONFIG, null, 2));
  fs.writeFileSync(path.join(configDir, 'seed.json'), JSON.stringify({ session: SESSION, turns: TURNS }));
  execFileSync('python3', [
    '-c',
    `
import json, sqlite3, sys, time
d = sys.argv[1]
seed = json.load(open(d + '/seed.json'))
db = sqlite3.connect(d + '/ai-chat.db')
db.executescript("CREATE TABLE IF NOT EXISTS chats (id INTEGER PRIMARY KEY AUTOINCREMENT, threadId TEXT, role TEXT, content TEXT, createdAt INTEGER); CREATE TABLE IF NOT EXISTS chat_refs (chatId INTEGER, messageId TEXT, threadId TEXT);")
now = int(time.time() * 1000)
for i, (role, content) in enumerate(seed['turns']):
    db.execute("INSERT INTO chats (threadId, role, content, createdAt) VALUES (?,?,?,?)", (seed['session'], role, content, now + i))
db.commit()
`,
    configDir,
  ]);
  let app;
  try {
    app = await electron.launch({
      args: [path.join(REPO, 'app'), '--enable-logging', '--dev', '--config-dir-path', configDir, '--ozone-platform=x11', '--no-sandbox', '--disable-gpu'],
      env: { ...process.env, PLAYWRIGHT: '1' },
      timeout: 60000,
    });
    app.process().stdout.on('data', (d) => process.stdout.write('[out] ' + d));
    app.process().stderr.on('data', (d) => process.stdout.write('[err] ' + d));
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
      for (const w of BrowserWindow.getAllWindows()) { w.setBounds({ x: 0, y: 0, width: 1500, height: 960 }); }
    });
    await sleep(3000);
    await win.locator('.ai-float-panel').waitFor({ timeout: 20000 });
    await sleep(1000);
    const shot = async (name) => {
      const f = path.join(outDir, `${prefix}-${name}.png`);
      await win.locator('.ai-float-panel').screenshot({ path: f });
      console.log('screenshot', f);
    };
    console.log('TOGGLE', JSON.stringify(await win.evaluate(() => { const b = document.querySelector('.ai-toggle-btn'); return b && { text: b.textContent, fontSize: getComputedStyle(b).fontSize }; })));
    const tb = win.locator('.ai-toggle-btn').first();
    if (await tb.count()) await tb.screenshot({ path: path.join(outDir, `${prefix}-launcher.png`) });
    // 1: conversation without a focused thread
    await shot('conversation');
    // 2: focused thread (subject in header) and hover state is not needed
    await win.evaluate(() => {
      const { FocusedContentStore, Thread } = $m;
      const thread = new Thread({ id: 't-smoke', subject: 'Q3 budget review: headcount forecast', snippet: 'budget' });
      FocusedContentStore._focused = FocusedContentStore._focused || {};
      FocusedContentStore._focused.thread = thread;
      FocusedContentStore.trigger({ impactsCollection: () => true });
    });
    await sleep(800);
    await shot('conversation-thread');
    await win.evaluate(() => { document.querySelector('.ai-chat-scroll').scrollTop = 0; });
    // Force :hover on the first assistant turn through the DevTools protocol so the
    // hover-only footer (copy, retry, draft) shows in the screenshot.
    const cdp = await win.context().newCDPSession(win);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.ai-turn.assistant' });
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
    await sleep(500);
    await shot('conversation-thread-hover');
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    const u = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.ai-turn.user' });
    await cdp.send('CSS.forcePseudoState', { nodeId: u.nodeId, forcedPseudoClasses: ['hover'] });
    await sleep(500);
    await shot('conversation-thread-hover-user');
    await cdp.send('CSS.forcePseudoState', { nodeId: u.nodeId, forcedPseudoClasses: [] });
    // 3: empty state with suggestion chips (new chat)
    await win.locator('.ai-clear-btn').click();
    await sleep(800);
    await shot('empty-thread');
    // 4: type text so Send is enabled
    await win.locator('.ai-chat-input textarea').fill('What is the deadline?');
    await sleep(300);
    await shot('empty-thread-send-enabled');
  } finally {
    if (app) await app.close().catch(() => {});
    fs.rmSync(configDir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
