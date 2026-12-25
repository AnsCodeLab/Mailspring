// Local OpenAI-compatible stub: logs every request, answers from canned rules.
const http = require('http');
const fs = require('fs');
const LOG = '/tmp/ms36/app/requests.jsonl';
const PORT = 18436;
http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch (e) {}
      const msgs = body.messages || [];
      const all = msgs.map((m) => m.content).join('\n');
      fs.appendFileSync(LOG, JSON.stringify({ url: req.url, messages: msgs }) + '\n');
      if (!req.url.endsWith('/chat/completions')) { res.writeHead(404); return res.end(); }
      const system = (msgs.find((m) => m.role === 'system') || {}).content || '';
      let answer;
      const isReply = system.includes('Write a reply email');
      const isNext = system.includes('Output only the next sentence');
      if (isReply) answer = 'Hi Bob,\n\nFriday works for me. I will be there at 6pm.\n\nBest,\nSmoke';
      else if (isNext) answer = 'Let me know if you need anything else.';
      else {
        const html = (all.split('HTML:\n')[1] || '').trim();
        if (all.includes('SHORT-CUSTOM')) answer = '<div>CUSTOM-RESULT</div>';
        else if (all.includes('Fix spelling')) answer = html.replace(/recieve/g, 'receive').replace(/wrold/g, 'world');
        else if (html.includes('item three')) answer = '<ul><li><div>Short A</div></li><li><div>Short B</div></li></ul>';
        else if (html.includes('Para three')) answer = '<div>Short A</div><div>Short B</div>';
        else answer = html.replace(/paragraph/g, 'para').replace(/\bone\b/g, 'ONE');
      }
      const slow = all.includes('SLOWTEST') ? 30000 : 0;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = () => {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: answer } }] }) + '\n\n');
        res.end('data: [DONE]\n\n');
      };
      if (slow) { const t = setTimeout(send, slow); res.on('close', () => clearTimeout(t)); } else send();
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log('stub on ' + PORT));
