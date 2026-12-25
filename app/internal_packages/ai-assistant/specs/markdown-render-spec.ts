import ReactDOM from 'react-dom';
import { renderReply } from '../lib/markdown/render';
import { toCsv } from '../lib/markdown/parse';
import * as code from '../lib/markdown/code';

// The reply that rendered as three separate lists, each numbered "1.", before the parser swap.
const NUMBERED_REPLY = [
  'Here is what to do next:',
  '',
  '1. **Review the alerts.** Open the dashboard and',
  '   check each alert against the runbook.',
  '',
  '2. **Triage duplicates.** Mark repeated alerts as',
  '   duplicates.',
  '',
  '3. **Notify the team.** Send a short summary.',
].join('\n');

describe('renderReply', function () {
  const hosts: HTMLElement[] = [];

  const mount = (markdown: string, opts?: { streaming?: boolean }): HTMLElement => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    ReactDOM.render(renderReply(markdown, opts), host);
    return host;
  };

  afterEach(function () {
    while (hosts.length) {
      const host = hosts.pop();
      ReactDOM.unmountComponentAtNode(host);
      host.remove();
    }
  });

  describe('lists', function () {
    it('renders blank-line separated numbered items as one ordered list of three', function () {
      const host = mount(NUMBERED_REPLY);
      expect(host.querySelectorAll('ol').length).toBe(1);
      const items = host.querySelectorAll('ol > li');
      expect(items.length).toBe(3);
      expect(items[0].querySelector('strong').textContent).toBe('Review the alerts.');
      expect(items[1].textContent).toContain('Triage duplicates.');
      expect(items[2].textContent).toContain('Notify the team.');
    });

    it('keeps the number the model started the list at', function () {
      const host = mount('3. three\n4. four');
      expect(host.querySelector('ol').getAttribute('start')).toBe('3');
    });

    it('keeps the paragraphs of a loose list item apart', function () {
      const host = mount('1. **Title.**\n\n   Explanation text.\n\n   Second para.');
      const paragraphs = Array.from(host.querySelectorAll('ol > li > p')).map((p) => p.textContent);
      expect(paragraphs).toEqual(['Title.', 'Explanation text.', 'Second para.']);
    });

    it('keeps a tight list item inline in its <li>', function () {
      const host = mount('- one\n- two');
      expect(host.querySelector('li > p')).toBeNull();
      expect(host.querySelectorAll('li')[0].textContent).toBe('one');
    });

    it('keeps the checkbox of a loose task item inside its first paragraph', function () {
      const host = mount('- [x] a\n\n- [ ] b');
      const items = Array.from(host.querySelectorAll('li.ai-md-task'));
      expect(items.length).toBe(2);
      for (const li of items) {
        expect(li.querySelector(':scope > input')).toBeNull();
        expect(li.querySelector(':scope > p > input[type=checkbox]')).not.toBeNull();
      }
      expect(items[0].querySelector('p').textContent).toBe('a');
      expect((items[0].querySelector('input') as HTMLInputElement).checked).toBe(true);
      expect((items[1].querySelector('input') as HTMLInputElement).checked).toBe(false);
    });

    it('keeps the checkbox of a tight task item next to its text', function () {
      const host = mount('- [x] only');
      const li = host.querySelector('li.ai-md-task');
      expect(li.firstElementChild.tagName).toBe('INPUT');
      expect(li.textContent).toBe('only');
    });

    it('renders nested lists and task lists', function () {
      const host = mount('- parent\n  - child\n- [x] done\n- [ ] todo');
      expect(host.querySelectorAll('ul ul > li').length).toBe(1);
      const boxes = host.querySelectorAll('input[type=checkbox]');
      expect(boxes.length).toBe(2);
      expect((boxes[0] as HTMLInputElement).checked).toBe(true);
      expect((boxes[1] as HTMLInputElement).checked).toBe(false);
      expect((boxes[0] as HTMLInputElement).disabled).toBe(true);
    });
  });

  describe('inline formatting', function () {
    it('renders emphasis, strikethrough, inline code and single newlines as line breaks', function () {
      const host = mount('**bold** *it* ~~gone~~ `x`\nsecond line');
      expect(host.querySelector('strong').textContent).toBe('bold');
      expect(host.querySelector('em').textContent).toBe('it');
      expect(host.querySelector('del').textContent).toBe('gone');
      expect(host.querySelector('code.ai-inline-code').textContent).toBe('x');
      expect(host.querySelectorAll('p br').length).toBe(1);
    });

    it('renders headings, quotes and rules', function () {
      const host = mount('# Title\n\n> quoted\n\n---\n\ntext');
      expect(host.querySelector('.ai-md-heading').textContent).toBe('Title');
      expect(host.querySelector('blockquote').textContent).toContain('quoted');
      expect(host.querySelectorAll('hr').length).toBe(1);
    });
  });

  describe('tables', function () {
    const TABLE =
      '| Name | Qty | Price |\n|:-----|:---:|------:|\n| Pens | 3 | 1.50 |\n| Ink | 10 | 12 |';

    it('renders header, body rows and GFM alignment', function () {
      const host = mount(TABLE);
      expect(host.querySelectorAll('table thead th').length).toBe(3);
      expect(host.querySelectorAll('table tbody tr').length).toBe(2);
      const aligns = Array.from(host.querySelectorAll('thead th')).map(
        (th: HTMLElement) => th.style.textAlign
      );
      expect(aligns).toEqual(['left', 'center', 'right']);
      const bodyAligns = Array.from(host.querySelectorAll('tbody tr:first-child td')).map(
        (td: HTMLElement) => td.style.textAlign
      );
      expect(bodyAligns).toEqual(['left', 'center', 'right']);
    });

    it('wraps the table in a scroll container', function () {
      const host = mount(TABLE);
      expect(host.querySelector('.ai-md-table-scroll > table')).not.toBeNull();
    });

    it('copies the table as CSV from the Copy as CSV button', function () {
      const clipboard = require('@electron/remote').clipboard;
      spyOn(clipboard, 'writeText');
      const host = mount('| a | b |\n|---|---|\n| x, y | say "hi" |');
      (host.querySelector('.ai-md-table-copy') as HTMLElement).click();
      expect(clipboard.writeText).toHaveBeenCalledWith('a,b\r\n"x, y","say ""hi"""');
    });

    it('does not treat a streamed header with no separator row as a table', function () {
      const host = mount('| a | b |');
      expect(host.querySelector('table')).toBeNull();
      expect(host.textContent).toContain('| a | b |');
    });
  });

  describe('toCsv', function () {
    it('quotes fields with commas, quotes and newlines and doubles embedded quotes', function () {
      expect(toCsv([['plain', 'a,b', 'q"q', 'two\nlines']])).toBe(
        'plain,"a,b","q""q","two\nlines"'
      );
    });

    it('joins rows with CRLF', function () {
      expect(toCsv([['a'], ['b']])).toBe('a\r\nb');
    });

    it('prefixes cells that a spreadsheet would run as a formula', function () {
      expect(toCsv([['=SUM(A1)', '+1+1', '-2+3', '@x', 'ok']])).toBe(
        "'=SUM(A1),'+1+1,'-2+3,'@x,ok"
      );
    });

    it('leaves plain numbers, including negative ones, as they are', function () {
      expect(toCsv([['-5', '+3', '1,5', '-0.25']])).toBe('-5,+3,"1,5",-0.25');
    });
  });

  describe('entities', function () {
    it('decodes common named entities', function () {
      const host = mount('a &mdash; b&hellip; &copy; &rarr;');
      expect(host.querySelector('p').textContent).toBe('a \u2014 b\u2026 \u00a9 \u2192');
    });

    it('leaves names that only exist on Object.prototype as written', function () {
      const host = mount('&constructor; &toString; &hasOwnProperty;');
      expect(host.querySelector('p').textContent).toBe('&constructor; &toString; &hasOwnProperty;');
    });

    it('decodes &amp; in a link target so its query string survives', function () {
      const host = mount('[q](https://example.com/s?a=1&amp;b=2)');
      expect(host.querySelector('a').getAttribute('href')).toBe('https://example.com/s?a=1&b=2');
    });
  });

  describe('raw HTML', function () {
    it('shows <script> and <img onerror> as text and creates no such elements', function () {
      const host = mount('before <script>alert(1)</script> and <img src=x onerror=alert(1)> after');
      expect(host.querySelector('script')).toBeNull();
      expect(host.querySelector('img')).toBeNull();
      expect(host.querySelector('[onerror]')).toBeNull();
      expect(host.textContent).toContain('<script>alert(1)</script>');
      expect(host.textContent).toContain('<img src=x onerror=alert(1)>');
    });

    it('shows a raw HTML block as text', function () {
      const host = mount('<div onclick="evil()">\n<style>body{display:none}</style>\n</div>');
      expect(host.querySelector('style')).toBeNull();
      expect(host.querySelector('[onclick]')).toBeNull();
      expect(host.textContent).toContain('<style>body{display:none}</style>');
    });

    it('does not let highlighted code introduce elements', function () {
      const host = mount('```html\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n```');
      expect(host.querySelector('script')).toBeNull();
      expect(host.querySelector('img')).toBeNull();
      expect(host.querySelector('[onerror]')).toBeNull();
      expect(host.querySelector('pre code').textContent).toContain('<script>alert(1)</script>');
    });

    it('decodes the entities a reader would expect to see decoded', function () {
      const host = mount('AT&amp;T &lt;b&gt; &#65;');
      expect(host.querySelector('p').textContent).toBe('AT&T <b> A');
    });
  });

  describe('images', function () {
    it('never loads a remote image and shows alt text and URL instead', function () {
      const host = mount('![company logo](https://evil.test/track.png?d=secret)');
      expect(host.querySelector('img')).toBeNull();
      expect(host.textContent).toContain('[image: company logo]');
      expect(host.textContent).toContain('https://evil.test/track.png?d=secret');
    });

    it('shows a data: image', function () {
      const host = mount('![dot](data:image/png;base64,iVBORw0KGgo=)');
      const img = host.querySelector('img');
      expect(img).not.toBeNull();
      expect(img.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
      expect(img.getAttribute('alt')).toBe('dot');
    });

    it('does not show a scripted-type data: image', function () {
      const host = mount('![x](data:text/html;base64,PHNjcmlwdD4=)');
      expect(host.querySelector('img')).toBeNull();
    });
  });

  describe('links', function () {
    it('renders an https link as an anchor with the full URL as title and no click handler', function () {
      const host = mount('[docs](https://example.com/a?b=1)');
      const a = host.querySelector('a');
      expect(a.getAttribute('href')).toBe('https://example.com/a?b=1');
      expect(a.getAttribute('title')).toBe('https://example.com/a?b=1');
      expect(a.textContent).toBe('docs');
    });

    it('renders mailto links and bare URLs as anchors', function () {
      const host = mount('[mail](mailto:a@example.com) and https://example.org/x');
      const hrefs = Array.from(host.querySelectorAll('a')).map((a) => a.getAttribute('href'));
      expect(hrefs).toEqual(['mailto:a@example.com', 'https://example.org/x']);
    });

    it('renders javascript:, data:, file: and relative links as plain text', function () {
      const host = mount(
        '[a](javascript:alert(1)) [b](data:text/html,x) [c](file:///etc/passwd) [d](/relative) [e](example.com)'
      );
      expect(host.querySelector('a')).toBeNull();
      expect(host.querySelector('[href]')).toBeNull();
      expect(host.querySelector('p').textContent).toBe('a b c d e');
    });
  });

  describe('code blocks', function () {
    it('highlights a fenced block, labels the language and copies the raw code', function () {
      const clipboard = require('@electron/remote').clipboard;
      spyOn(clipboard, 'writeText');
      const host = mount('```ts\nconst x: number = 1; // one\n```');
      expect(host.querySelector('.ai-code-lang').textContent).toBe('ts');
      expect(host.querySelector('pre code .hljs-keyword').textContent).toBe('const');
      expect(host.querySelector('pre code .hljs-comment')).not.toBeNull();
      (host.querySelector('.ai-code-copy') as HTMLElement).click();
      expect(clipboard.writeText).toHaveBeenCalledWith('const x: number = 1; // one');
    });

    it('leaves an unknown language as plain text instead of guessing', function () {
      const host = mount('```klingon\nqapla\n```');
      expect(host.querySelector('pre code').textContent).toBe('qapla');
      expect(host.querySelector('pre code span')).toBeNull();
    });

    it('shows a very large block unhighlighted', function () {
      const host = mount('```js\n' + 'let a = 1;\n'.repeat(1500) + '```');
      expect(host.querySelector('pre code .hljs-keyword')).toBeNull();
      expect(host.querySelector('pre code').textContent.length).toBeGreaterThan(12000);
    });

    it('shows a block with a very long line unhighlighted, and does so quickly', function () {
      const started = Date.now();
      const host = mount('```java\n' + 'x'.repeat(8000) + '\n```');
      expect(Date.now() - started).toBeLessThan(500);
      expect(host.querySelector('pre code span')).toBeNull();
      expect(host.querySelector('pre code').textContent.length).toBe(8000);
    });

    it('renders an unlabelled fence as plain text', function () {
      const host = mount('```\nif (a) { b }\n```');
      expect(host.querySelector('pre code span')).toBeNull();
      expect(host.querySelector('.ai-code-lang')).toBeNull();
    });
  });

  describe('reference links', function () {
    it('links a reference whose definition arrives after the paragraph', function () {
      const host = mount('See [docs][1].', { streaming: true });
      expect(host.querySelector('a')).toBeNull();
      ReactDOM.render(
        renderReply('See [docs][1].\n\n[1]: https://example.com/docs', { streaming: true }),
        host
      );
      expect(host.querySelector('a').getAttribute('href')).toBe('https://example.com/docs');
      ReactDOM.render(renderReply('See [docs][1].\n\n[1]: https://example.com/docs'), host);
      expect(host.querySelectorAll('a').length).toBe(1);
    });
  });

  describe('streaming', function () {
    it('leaves earlier blocks mounted as the reply grows', function () {
      const host = mount('First paragraph.\n\n```js\nlet a = 1;\n```\n\nSecond');
      const para = host.querySelector('p');
      const pre = host.querySelector('pre');
      ReactDOM.render(
        renderReply('First paragraph.\n\n```js\nlet a = 1;\n```\n\nSecond paragraph, longer', {
          streaming: true,
        }),
        host
      );
      expect(host.querySelector('p')).toBe(para);
      expect(host.querySelector('pre')).toBe(pre);
      expect(host.textContent).toContain('Second paragraph, longer');
    });

    it('does not highlight a finished block again when a later block streams in', function () {
      const first = '```js\nlet a = 1;\n```\n\nSecond';
      const host = mount(first, { streaming: true });
      const spy = spyOn(code, 'highlightCode').andCallThrough();
      ReactDOM.render(renderReply(first + ' paragraph', { streaming: true }), host);
      expect(spy).not.toHaveBeenCalled();
    });

    it('leaves a still-open code fence unhighlighted until it closes', function () {
      const host = mount('```js\nlet a = 1;', { streaming: true });
      expect(host.querySelector('pre code').textContent).toBe('let a = 1;');
      expect(host.querySelector('pre code span')).toBeNull();
      ReactDOM.render(renderReply('```js\nlet a = 1;\n```', { streaming: true }), host);
      expect(host.querySelector('pre code .hljs-keyword')).not.toBeNull();
    });

    it('puts the cursor inline after the last text of the last block', function () {
      const host = mount('One\n\nTwo words', { streaming: true });
      const paragraphs = host.querySelectorAll('p');
      expect(paragraphs[1].lastElementChild.className).toContain('ai-cursor');
      expect(paragraphs[0].querySelector('.ai-cursor')).toBeNull();
    });

    it('shows no cursor once streaming has ended', function () {
      const host = mount('One\n\nTwo words');
      expect(host.querySelector('.ai-cursor')).toBeNull();
    });

    it('puts the cursor after the last list item text', function () {
      const host = mount('- a\n- b', { streaming: true });
      const items = host.querySelectorAll('li');
      expect(items[1].querySelector('.ai-cursor')).not.toBeNull();
      expect(items[0].querySelector('.ai-cursor')).toBeNull();
    });
  });
});
