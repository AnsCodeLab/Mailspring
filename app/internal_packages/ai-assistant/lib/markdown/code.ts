import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('csharp', csharp);
hljs.registerLanguage('css', css);
hljs.registerLanguage('go', go);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('python', python);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);
hljs.registerAliases(['shell', 'console'], { languageName: 'bash' });

// Highlighting runs on the UI thread, and a grammar can take seconds on one very long token
// (a 20,000 character minified line took about 2.3 s), so large blocks and long lines are
// shown as plain code.
const MAX_HIGHLIGHT_CHARS = 12000;
const MAX_HIGHLIGHT_LINE = 400;

const hasLongLine = (code: string) => code.split('\n').some((l) => l.length > MAX_HIGHLIGHT_LINE);

// Highlighted markup for a fenced block, or null to show it as plain text. A language that
// was not named or is not registered is never guessed at (no auto-detection): a wrong guess
// colours prose and logs misleadingly.
export function highlightCode(code: string, lang: string | undefined): string | null {
  const name = (lang || '').toLowerCase();
  if (!name || code.length > MAX_HIGHLIGHT_CHARS || !hljs.getLanguage(name)) return null;
  if (hasLongLine(code)) return null;
  const { value } = hljs.highlight(code, { language: name, ignoreIllegals: true });
  // highlight.js escapes its input; the allow-list keeps the result to token spans even if
  // a grammar or a future version were to emit anything else.
  return DOMPurify.sanitize(value, { ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['class'] });
}
