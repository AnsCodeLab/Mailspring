import { Lexer, Token, Tokens } from 'marked';

// Replies are lexed, never turned into an HTML string: the renderer maps each token to React
// elements, so model or email-derived text can only ever become text nodes.
// `breaks` keeps single newlines as line breaks, which drafts shown in chat rely on
// (address and signature lines).
export type LexedReply = {
  blocks: Token[];
  // Reference definitions ("[1]: https://...") resolve links in blocks that precede them, so a
  // block's rendering depends on them as well as on its own source.
  linksKey: string;
};

export function lexReply(markdown: string): LexedReply {
  const tokens = Lexer.lex(markdown, { gfm: true, breaks: true });
  return {
    blocks: tokens.filter((t) => t.type !== 'space' && t.type !== 'def'),
    linksKey: JSON.stringify(tokens.links),
  };
}

const SAFE_LINK_PROTOCOLS = ['http:', 'https:', 'mailto:'];

// Only absolute http, https and mailto URLs become anchors. The app's global click handler
// opens them externally (and prefixes http:// onto scheme-less hrefs, so relative ones must
// never reach it).
export function safeLinkHref(href: string): string | null {
  const trimmed = (href || '').trim();
  try {
    return SAFE_LINK_PROTOCOLS.includes(new URL(trimmed).protocol) ? trimmed : null;
  } catch (err) {
    return null;
  }
}

// Raster formats only; nothing here can carry script or reference another resource.
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/]+=*$/;

export function isDataImage(src: string): boolean {
  return DATA_IMAGE.test((src || '').trim());
}

const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', '\u00a0'],
  ['mdash', '\u2014'],
  ['ndash', '\u2013'],
  ['hellip', '\u2026'],
  ['lsquo', '\u2018'],
  ['rsquo', '\u2019'],
  ['ldquo', '\u201c'],
  ['rdquo', '\u201d'],
  ['laquo', '\u00ab'],
  ['raquo', '\u00bb'],
  ['bull', '\u2022'],
  ['middot', '\u00b7'],
  ['copy', '\u00a9'],
  ['reg', '\u00ae'],
  ['trade', '\u2122'],
  ['times', '\u00d7'],
  ['divide', '\u00f7'],
  ['deg', '\u00b0'],
  ['euro', '\u20ac'],
  ['pound', '\u00a3'],
  ['larr', '\u2190'],
  ['rarr', '\u2192'],
]);

// marked leaves entities undecoded in text tokens and link targets; React would otherwise
// print "&amp;" and a link would keep "&amp;" in its query string. A Map keeps names such as
// "constructor" from resolving through Object.prototype.
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g,
    (match, dec, hex, name) => {
      if (name) return NAMED_ENTITIES.get(name) ?? match;
      const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      try {
        return String.fromCodePoint(code);
      } catch (err) {
        return match;
      }
    }
  );
}

// A fenced code token carries the closing fence in `raw` only when the model has written it,
// so an open fence (mid-stream) is distinguishable from a finished one.
export function isFenceClosed(raw: string): boolean {
  const opening = /^ {0,3}(`{3,}|~{3,})/.exec(raw);
  if (!opening) return true;
  const lines = raw.replace(/\s+$/, '').split('\n');
  if (lines.length < 2) return false;
  const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[lines.length - 1]);
  return !!closing && closing[1][0] === opening[1][0] && closing[1].length >= opening[1].length;
}

// Plain text of inline tokens, for CSV cells and accessible labels.
export function inlineToText(tokens: Token[] | undefined): string {
  if (!tokens) return '';
  return tokens
    .map((t) => {
      switch (t.type) {
        case 'br':
          return ' ';
        case 'codespan':
        case 'escape':
          return (t as Tokens.Codespan).text;
        case 'image':
          return (t as Tokens.Image).text;
        default: {
          const inner = (t as Tokens.Generic).tokens as Token[] | undefined;
          return inner ? inlineToText(inner) : decodeEntities((t as Tokens.Text).text ?? t.raw);
        }
      }
    })
    .join('');
}

const PLAIN_NUMBER = /^[-+]?\d+(?:[.,]\d+)*$/;
const FORMULA_START = /^[=+\-@\t\r]/;

function csvField(raw: string): string {
  // A cell a spreadsheet would execute as a formula is shown as text instead; a bare number
  // such as -5 is not one.
  const cell = FORMULA_START.test(raw) && !PLAIN_NUMBER.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

// RFC 4180: CRLF between records, fields containing a comma, quote or newline are quoted
// and embedded quotes doubled.
export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvField).join(',')).join('\r\n');
}
