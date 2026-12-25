import React from 'react';
import { Token, Tokens } from 'marked';
import { localized } from 'mailspring-exports';
import {
  decodeEntities,
  inlineToText,
  isDataImage,
  isFenceClosed,
  lexReply,
  safeLinkHref,
  toCsv,
} from './parse';
import { highlightCode } from './code';
import { Chart, parseChartSpec } from './chart';

export type RenderReplyOptions = {
  // The reply is still arriving: an open code or chart fence is shown as such and the cursor
  // follows the last text.
  streaming?: boolean;
};

const COPIED_FLASH_MS = 1500;
const MAX_IMAGE_URL_SHOWN = 200;

function CopyButton({
  className,
  label,
  getText,
}: {
  className: string;
  label: string;
  getText: () => string;
}) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout>>();
  React.useEffect(() => () => clearTimeout(timer.current), []);
  const onClick = () => {
    require('@electron/remote').clipboard.writeText(getText());
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_FLASH_MS);
  };
  return (
    <button type="button" className={className} onClick={onClick}>
      {copied ? localized('Copied') : label}
    </button>
  );
}

const Cursor = () => <span className="ai-cursor">▊</span>;

// ─── Inline ──────────────────────────────────────────────────────────────────────

function renderInline(tokens: Token[] | undefined): React.ReactNode[] {
  return (tokens || []).map((t, i) => {
    const inner = (t as Tokens.Generic).tokens as Token[] | undefined;
    switch (t.type) {
      case 'text':
        return inner ? (
          <React.Fragment key={i}>{renderInline(inner)}</React.Fragment>
        ) : (
          decodeEntities((t as Tokens.Text).text)
        );
      case 'escape':
        return (t as Tokens.Escape).text;
      case 'strong':
        return <strong key={i}>{renderInline(inner)}</strong>;
      case 'em':
        return <em key={i}>{renderInline(inner)}</em>;
      case 'del':
        return <del key={i}>{renderInline(inner)}</del>;
      case 'codespan':
        return (
          <code key={i} className="ai-inline-code">
            {(t as Tokens.Codespan).text}
          </code>
        );
      case 'br':
        return <br key={i} />;
      case 'link': {
        const href = safeLinkHref(decodeEntities((t as Tokens.Link).href));
        const label = renderInline(inner);
        return href ? (
          <a key={i} href={href} title={href} rel="noopener noreferrer">
            {label}
          </a>
        ) : (
          <React.Fragment key={i}>{label}</React.Fragment>
        );
      }
      case 'image': {
        const { href, text } = t as Tokens.Image;
        if (isDataImage(href)) return <img key={i} className="ai-md-img" src={href} alt={text} />;
        // A remote image would be fetched the moment it is shown, which lets text planted in an
        // email smuggle data out in the URL; it is shown as text and never requested.
        const shown =
          href.length > MAX_IMAGE_URL_SHOWN ? `${href.slice(0, MAX_IMAGE_URL_SHOWN)}…` : href;
        return (
          <span key={i} className="ai-md-remote-image">
            {`[image: ${text}] (${shown})`}
          </span>
        );
      }
      default:
        // Inline HTML and anything unrecognised is shown as the text the model wrote.
        return t.raw;
    }
  });
}

// ─── Blocks ──────────────────────────────────────────────────────────────────────

function CodeBlock({ code, lang, plain }: { code: string; lang?: string; plain: boolean }) {
  const html = React.useMemo(() => (plain ? null : highlightCode(code, lang)), [code, lang, plain]);
  return (
    <div className="ai-code-block">
      <div className="ai-code-header">
        {lang && <span className="ai-code-lang">{lang}</span>}
        <CopyButton className="ai-code-copy" label={localized('Copy')} getText={() => code} />
      </div>
      <pre>
        {html !== null ? (
          <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <code>{code}</code>
        )}
      </pre>
    </div>
  );
}

function ChartBlock({ source, open }: { source: string; open: boolean }) {
  const result = React.useMemo(() => (open ? null : parseChartSpec(source)), [source, open]);
  if (!result) {
    return (
      <div className="ai-chart-pending" role="status">
        {localized('Drawing chart…')}
      </div>
    );
  }
  if (result.ok === true) return <Chart spec={result.spec} />;
  return (
    <>
      <CodeBlock code={source} lang="chart" plain />
      <p className="ai-chart-error">
        {localized("Couldn't draw this chart")} ({result.error})
      </p>
    </>
  );
}

function TableBlock({ table }: { table: Tokens.Table }) {
  const csv = () =>
    toCsv([
      table.header.map((c) => inlineToText(c.tokens)),
      ...table.rows.map((row) => row.map((c) => inlineToText(c.tokens))),
    ]);
  const cell = (c: Tokens.TableCell, Tag: 'th' | 'td', i: number) => (
    <Tag key={i} style={c.align ? { textAlign: c.align } : undefined}>
      {renderInline(c.tokens)}
    </Tag>
  );
  return (
    <div className="ai-md-table-wrap">
      <div className="ai-md-table-actions">
        <CopyButton className="ai-md-table-copy" label={localized('Copy as CSV')} getText={csv} />
      </div>
      <div className="ai-md-table-scroll">
        <table className="ai-md-table">
          <thead>
            <tr>{table.header.map((c, i) => cell(c, 'th', i))}</tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r}>{row.map((c, i) => cell(c, 'td', i))}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Rendered inside the item's first paragraph so a loose item keeps it on the label's line.
const checkbox = (item: Tokens.ListItem) => (
  <input key="task" type="checkbox" checked={!!item.checked} disabled readOnly />
);

function renderListItem(item: Tokens.ListItem, key: number, live: boolean): React.ReactNode {
  return (
    <li key={key} className={item.task ? 'ai-md-task' : undefined}>
      {renderBlocks(item.tokens, live, item.loose, item.task ? checkbox(item) : undefined)}
    </li>
  );
}

// Inside a list item marked emits `text` tokens where a paragraph would be. A tight item with
// one text run stays inline in its <li>; a loose item, or one with several text runs, needs
// real paragraphs or they run together.
function renderBlocks(
  tokens: Token[],
  live: boolean,
  loose = false,
  lead?: React.ReactNode
): React.ReactNode[] {
  const blocks = tokens.filter((t) => t.type !== 'space' && t.type !== 'def');
  const paragraphs = loose || blocks.filter((t) => t.type === 'text').length > 1;
  const rendered = blocks.map((t, i) =>
    renderBlock(
      t,
      live && i === blocks.length - 1,
      i,
      paragraphs && t.type === 'text',
      i === 0 ? lead : undefined
    )
  );
  const leadFits = blocks[0] && (blocks[0].type === 'paragraph' || blocks[0].type === 'text');
  return lead && !leadFits ? [lead, ...rendered] : rendered;
}

// `live` marks the token the reply is currently being written into.
function renderBlock(
  token: Token,
  live: boolean,
  key: number,
  textAsParagraph = false,
  lead?: React.ReactNode
): React.ReactNode {
  const inner = (token as Tokens.Generic).tokens as Token[] | undefined;
  switch (token.type) {
    case 'paragraph':
      return (
        <p key={key}>
          {lead}
          {renderInline(inner)}
          {live && <Cursor />}
        </p>
      );
    case 'text': {
      const content = (
        <>
          {lead}
          {inner ? renderInline(inner) : decodeEntities((token as Tokens.Text).text)}
          {live && <Cursor />}
        </>
      );
      return textAsParagraph ? (
        <p key={key}>{content}</p>
      ) : (
        <React.Fragment key={key}>{content}</React.Fragment>
      );
    }
    case 'heading': {
      const Tag = `h${Math.min((token as Tokens.Heading).depth + 2, 6)}` as
        | 'h3'
        | 'h4'
        | 'h5'
        | 'h6';
      return (
        <Tag key={key} className="ai-md-heading">
          {renderInline(inner)}
          {live && <Cursor />}
        </Tag>
      );
    }
    case 'list': {
      const list = token as Tokens.List;
      const Tag = list.ordered ? 'ol' : 'ul';
      const start =
        list.ordered && typeof list.start === 'number' && list.start !== 1 ? list.start : undefined;
      return (
        <Tag key={key} start={start}>
          {list.items.map((item, i) =>
            renderListItem(item, i, live && i === list.items.length - 1)
          )}
        </Tag>
      );
    }
    case 'blockquote':
      return (
        <blockquote key={key} className="ai-md-blockquote">
          {renderBlocks(inner, live)}
        </blockquote>
      );
    case 'hr':
      return <hr key={key} className="ai-md-hr" />;
    case 'table':
      return <TableBlock key={key} table={token as Tokens.Table} />;
    case 'code': {
      const { text, lang: info, raw } = token as Tokens.Code;
      const lang = (info || '').split(/\s+/)[0] || undefined;
      const open = live && !isFenceClosed(raw);
      // A partly written closing fence is not code.
      const code = open ? text.replace(/\n {0,3}[`~]{1,2}$/, '') : text;
      return lang === 'chart' ? (
        <ChartBlock key={key} source={code} open={open} />
      ) : (
        <CodeBlock key={key} code={code} lang={lang} plain={open} />
      );
    }
    default:
      // Block-level HTML and anything unrecognised is shown as the text the model wrote.
      return (
        <p key={key} className="ai-md-raw">
          {token.raw.replace(/\s+$/, '')}
          {live && <Cursor />}
        </p>
      );
  }
}

// A finished block never re-renders while later blocks stream in: the lexer hands back new
// token objects on every update, so equality is the source text it covers plus the reference
// definitions that text may resolve against.
const Block = React.memo(
  ({ token, live }: { token: Token; live: boolean; linksKey: string }) => (
    <>{renderBlock(token, live, 0)}</>
  ),
  (a, b) => a.token.raw === b.token.raw && a.live === b.live && a.linksKey === b.linksKey
);

export function renderReply(markdown: string, opts: RenderReplyOptions = {}): React.ReactElement {
  const { blocks: tokens, linksKey } = lexReply(markdown);
  return (
    <div className="ai-md">
      {tokens.map((token, i) => (
        <Block
          key={i}
          token={token}
          linksKey={linksKey}
          live={!!opts.streaming && i === tokens.length - 1}
        />
      ))}
    </div>
  );
}
