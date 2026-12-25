const fs = require('fs');
const REQ = '/tmp/ms36/app/requests.jsonl';
const reqs = () => fs.readFileSync(REQ, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const lastReq = () => reqs().pop();
const userText = (r) => r.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n---\n');

module.exports = async ({ app, main, find, shot, sleep }) => {
  const log = (...a) => console.log('##', ...a);
  await sleep(3000);
  await main.evaluate(() => $m.Actions.composeReply({ threadId: 't1', messageId: 'm1', type: 'reply', behavior: 'prefer-existing', popout: true }));
  const comp = await find('composer', 30000);
  await comp.locator('.composer-ai-assist').first().waitFor({ timeout: 30000 });
  await sleep(2500);
  const body = () => comp.evaluate(() => Object.values($m.DraftStore._draftSessions)[0].draft().body);
  let baseTail = '';
  const setOwn = async (ownHtml) => { await setOwnRaw(ownHtml); await sleep(800); await comp.locator('[data-slate-editor]').first().click(); await comp.keyboard.press('Control+Home'); await sleep(1000); baseTail = tailOf(await body()); };
  const setOwnRaw = async (ownHtml) => comp.evaluate((own) => {
    const s = Object.values($m.DraftStore._draftSessions)[0];
    const b = s.draft().body;
    const i = b.indexOf('<div><signature');
    s.changes.add({ body: own + b.slice(i) });
  }, ownHtml);
  const tailOf = (b) => b.slice(b.indexOf('<div><signature'));
  const btn = comp.locator('.composer-ai-assist button');
  const openMenu = async () => { await btn.click(); await comp.locator('.ai-assist-menu').waitFor(); };
  const clickItem = async (label) => { await openMenu(); await comp.locator('.ai-assist-menu [role=menuitem]', { hasText: label }).click(); };
  const settle = async (n) => { for (let i = 0; i < 40 && reqs().length < n; i++) await sleep(250); await sleep(800); };
  const dialogs = [];
  await app.evaluate(({ dialog }) => { global.__dialogs = []; dialog.showMessageBoxSync = (...a) => { global.__dialogs.push(JSON.stringify(a)); return 0; }; });

  // ---- UI: label, groups, keyboard ----
  log('button label:', JSON.stringify(await btn.innerText()), 'title:', await btn.getAttribute('title'));
  await openMenu();
  await sleep(300);
  await shot(comp, '01-menu-open');
  log('focused item after open:', await comp.evaluate(() => document.activeElement.textContent));
  await comp.keyboard.press('ArrowDown');
  log('after ArrowDown:', await comp.evaluate(() => document.activeElement.textContent));
  await comp.keyboard.press('End');
  log('after End:', await comp.evaluate(() => document.activeElement.textContent));
  await shot(comp, '02-menu-keyboard-end');
  log('menu roles:', JSON.stringify(await comp.evaluate(() => ({ menu: document.querySelector('.ai-assist-menu').getAttribute('role'), items: document.querySelectorAll('.ai-assist-menu [role=menuitem]').length, groups: [...document.querySelectorAll('.ai-assist-menu [role=group]')].map((g) => g.getAttribute('aria-label')), sep: document.querySelectorAll('.ai-assist-menu [role=separator]').length, note: !!document.querySelector('.ai-assist-menu .note') }))));
  await comp.keyboard.press('Escape');
  await sleep(300);
  log('menu closed after Escape:', !(await comp.locator('.ai-assist-menu').count()), '| composer window still open:', app.windows().some((w) => /composer/.test(decodeURIComponent(w.url()))));

  // ---- Draft a reply (typed note, keyboard run) ----
  const original = await body();
  const tail0 = tailOf(original);
  await comp.locator('[data-slate-editor]').first().click();
  await comp.keyboard.press('Control+Home');
  await comp.keyboard.type('say yes, after 5pm');
  await sleep(1000);
  const tailTyped = tailOf(await body());
  log('typed body:', JSON.stringify(await body()));
  await openMenu();
  await comp.keyboard.press('Enter'); // first item: Draft a reply
  await settle(1);
  const r1 = lastReq();
  log('REPLY request user content:\n' + userText(r1));
  log('REPLY system:', r1.messages[0].content.slice(0, 140));
  const afterReply = await body();
  log('REPLY body own:', JSON.stringify(afterReply.slice(0, afterReply.indexOf('<div><signature'))));
  log('REPLY tail byte-identical:', tailOf(afterReply) === tailTyped);
  await shot(comp, '03-after-draft-reply');

  // ---- Rewrites keep formatting, quote and signature byte-for-byte ----
  const OWN = '<div>First <b>paragraph</b> to recieve</div><div>Second paragraph with a <a href="https://x.test/l">link</a> wrold</div>';
  await setOwn(OWN);
  await sleep(500);
  await clickItem('Make shorter');
  await settle(2);
  const r2 = lastReq();
  log('SHORTER user content:\n' + userText(r2));
  const afterShort = await body();
  log('SHORTER body own:', JSON.stringify(afterShort.slice(0, afterShort.indexOf('<div><signature'))));
  log('SHORTER tail byte-identical:', tailOf(afterShort) === baseTail);
  log('SHORTER request contained quote/signature text:', /Italian place|Sent from/.test(userText(r2)));
  await shot(comp, '04-after-make-shorter');

  await setOwn(OWN);
  await sleep(500);
  await clickItem('Fix grammar');
  await settle(3);
  const afterGrammar = await body();
  log('GRAMMAR body own:', JSON.stringify(afterGrammar.slice(0, afterGrammar.indexOf('<div><signature'))));
  log('GRAMMAR tail byte-identical:', tailOf(afterGrammar) === baseTail);

  // ---- Suggest next line ----
  await setOwn('<div>Thanks for the invite.</div>');
  await sleep(500);
  await clickItem('Suggest next line');
  await settle(4);
  const afterNext = await body();
  log('NEXTLINE body own:', JSON.stringify(afterNext.slice(0, afterNext.indexOf('<div><signature'))));
  log('NEXTLINE tail byte-identical:', tailOf(afterNext) === baseTail);

  // ---- Selection: select the second paragraph only ----
  await setOwn(OWN);
  await sleep(800);
  const n0 = reqs().length;
  const para = comp.locator('[data-slate-editor]').getByText('Second paragraph with a').first();
  await para.click({ clickCount: 3 });
  await sleep(300);
  await btn.click();
  await comp.locator('.ai-assist-menu').waitFor();
  await shot(comp, '05-selection-menu-open');
  await comp.locator('.ai-assist-menu [role=menuitem]', { hasText: 'Make shorter' }).click();
  await settle(n0 + 1);
  const rs = lastReq();
  log('SELECTION request user content:\n' + userText(rs));
  const afterSel = await body();
  log('SELECTION body own:', JSON.stringify(afterSel.slice(0, afterSel.indexOf('<div><signature'))));
  log('SELECTION tail byte-identical:', tailOf(afterSel) === baseTail);
  await shot(comp, '06-after-selection-shorter');

  // ---- Selection inside a list ----
  await setOwn('<ul><li>item one</li><li>item two</li></ul>');
  await sleep(500);
  const li = comp.locator('[data-slate-editor] li').first();
  await li.dblclick({ position: { x: 52, y: 8 } });
  await sleep(300);
  log('LIST selected text:', JSON.stringify(await comp.evaluate(() => String(window.getSelection()))));
  const n4 = reqs().length;
  await btn.click();
  await comp.locator('.ai-assist-menu [role=menuitem]', { hasText: 'Make shorter' }).click();
  await settle(n4 + 1);
  log('LIST request user content:\n' + userText(lastReq()));
  const afterList = await body();
  log('LIST body own:', JSON.stringify(afterList.slice(0, afterList.indexOf('<div><signature'))));
  await shot(comp, '12-list-selection-word');
  await setOwn('<ul><li>item one</li><li>item two</li></ul>');
  await sleep(500);
  await comp.locator('[data-slate-editor] li').first().click();
  await comp.keyboard.press('Home');
  await comp.keyboard.press('Shift+ArrowDown');
  await comp.keyboard.press('Shift+End');
  log('LIST2 selected text:', JSON.stringify(await comp.evaluate(() => String(window.getSelection()))));
  const n5 = reqs().length;
  await btn.click();
  await comp.locator('.ai-assist-menu [role=menuitem]', { hasText: 'Make shorter' }).click();
  await settle(n5 + 1);
  log('LIST2 request user content:\n' + userText(lastReq()));
  const afterList2 = await body();
  log('LIST2 body own:', JSON.stringify(afterList2.slice(0, afterList2.indexOf('<div><signature'))));
  await shot(comp, '13-list-selection-items');

  // ---- Selection where the model changes the block count ----
  const selectAllBlocks = async (selector, downs) => {
    await comp.locator(selector).first().click();
    await comp.keyboard.press('Home');
    for (let i = 0; i < downs; i++) await comp.keyboard.press('Shift+ArrowDown');
    await comp.keyboard.press('Shift+End');
  };
  await setOwn('<ul><li>item one</li><li>item two</li><li>item three</li></ul>');
  await sleep(500);
  await selectAllBlocks('[data-slate-editor] li', 2);
  log('LIST3 selected text:', JSON.stringify(await comp.evaluate(() => String(window.getSelection()))));
  const n6 = reqs().length;
  await btn.click();
  await comp.locator('.ai-assist-menu [role=menuitem]', { hasText: 'Make shorter' }).click();
  await settle(n6 + 1);
  const afterList3 = await body();
  log('LIST3 (3 items -> 2) body own:', JSON.stringify(afterList3.slice(0, afterList3.indexOf('<div><signature'))));
  await shot(comp, '14-list-three-to-two');
  await setOwn('<div>Para one</div><div>Para two</div><div>Para three</div>');
  await sleep(500);
  await selectAllBlocks('[data-slate-editor] div:has-text("Para one") >> nth=-1', 2);
  log('PARAS selected text:', JSON.stringify(await comp.evaluate(() => String(window.getSelection()))));
  const n7 = reqs().length;
  await btn.click();
  await comp.locator('.ai-assist-menu [role=menuitem]', { hasText: 'Make shorter' }).click();
  await settle(n7 + 1);
  const afterParas = await body();
  log('PARAS (3 -> 2) body own:', JSON.stringify(afterParas.slice(0, afterParas.indexOf('<div><signature'))));
  await shot(comp, '15-paragraphs-three-to-two');

  // ---- Cancel ----
  await setOwn('<div>SLOWTEST please make this short</div>');
  await sleep(500);
  const before = await body();
  const n1 = reqs().length;
  await clickItem('Make shorter');
  await settle(n1 + 1);
  log('CANCEL button label while busy:', JSON.stringify(await btn.innerText()));
  await shot(comp, '07-busy-cancel-button');
  await btn.click();
  await sleep(1500);
  log('CANCEL after click: label', JSON.stringify(await btn.innerText()), '| body unchanged:', (await body()) === before, (await body()) === before ? '' : JSON.stringify([before.slice(0,200), (await body()).slice(0,200)]), '| dialogs:', await app.evaluate(() => global.__dialogs.length));
  // Escape path
  const n2 = reqs().length;
  await clickItem('Make shorter');
  await settle(n2 + 1);
  log('focus before Escape:', await comp.evaluate(() => document.activeElement.tagName + '.' + (document.activeElement.className || '').toString().slice(0, 40)));
  await comp.keyboard.press('Escape');
  await sleep(1500);
  log('ESCAPE (no editor click): label', JSON.stringify(await btn.innerText()), '| body unchanged:', (await body()) === before, (await body()) === before ? '' : JSON.stringify([before.slice(0,200), (await body()).slice(0,200)]), '| composer window still open:', app.windows().some((w) => /composer/.test(decodeURIComponent(w.url()))), '| dialogs:', await app.evaluate(() => global.__dialogs.length));

  // ---- Preferences: edit instruction, run without restart ----
  await main.evaluate(() => { $m.Actions.switchPreferencesTab('AIAssistant'); $m.Actions.openPreferences(); });
  const prefs = await find('settings', 30000).catch(() => null);
  let prefPage = prefs;
  if (!prefPage) { await sleep(3000); prefPage = app.windows().find((w) => /preferences|settings/i.test(decodeURIComponent(w.url()))) || app.windows().pop(); }
  await prefPage.locator('.composer-instructions').waitFor({ timeout: 20000 });
  await prefPage.locator('.composer-instructions').scrollIntoViewIfNeeded();
  await sleep(500);
  await shot(prefPage, '08-prefs-composer-commands', '.composer-instructions');
  const ta = prefPage.locator('#composer-instruction-shorter');
  log('PREFS placeholder:', await ta.getAttribute('placeholder'));
  await ta.fill('SHORT-CUSTOM: cut it to one word.');
  await sleep(500);
  log('PREFS stored:', JSON.stringify(await main.evaluate(() => AppEnv.config.get('ai-assistant.composer.instructions.shorter'))));
  await shot(prefPage, '09-prefs-edited', '.composer-instructions');
  await setOwn('<div>A long winded paragraph that should be cut</div>');
  await sleep(500);
  const n3 = reqs().length;
  await clickItem('Make shorter');
  await settle(n3 + 1);
  log('CUSTOM request user content:\n' + userText(lastReq()));
  const afterCustom = await body();
  log('CUSTOM body own:', JSON.stringify(afterCustom.slice(0, afterCustom.indexOf('<div><signature'))));
  await prefPage.locator('.composer-instruction', { has: prefPage.locator('#composer-instruction-shorter') }).locator('.composer-instruction-reset').click();
  await sleep(500);
  log('PREFS after Reset stored:', JSON.stringify(await main.evaluate(() => AppEnv.config.get('ai-assistant.composer.instructions.shorter') ?? null)), '| textarea value:', JSON.stringify(await ta.inputValue()));
  await shot(prefPage, '10-prefs-after-reset', '.composer-instructions');
};
