import React from 'react';
import ReactDOM from 'react-dom';
import {
  localized,
  SanitizeTransformer,
  RegExpUtils,
  DatabaseStore,
  DOMUtils,
  Thread,
} from 'mailspring-exports';
import { AIService } from './ai-service';
import { AIConfig, ComposerCommandKey } from './config';
import { buildRewritePrompt, buildReplyPrompt, SenderIdentity } from './prompts';
import { suggestNextLine } from './next-line';
import { COMPOSER_COMMAND_GROUPS, COMPOSER_COMMANDS } from './composer-commands';
import { replaceSnapshot, snapshotSelection, SelectionSnapshot } from './composer-selection';
import { restrictMarkupToInput } from './composer-markup';
import { loadThreadMessages } from './thread-context';
import { ensurePrivacyNoticeAccepted } from './privacy-notice';
import { SOFT_NEWLINE, wrapPlaintext } from '../../../src/components/composer-editor/plaintext';

type CommandKey = ComposerCommandKey;
type RewriteKey = Exclude<CommandKey, 'reply' | 'nextline'>;

const REWRITE_KEYS: CommandKey[] = ['rewrite', 'shorter', 'longer', 'formal', 'casual', 'grammar'];

// The default-font wrapper the draft's `body` getter puts around the whole serialized editor
// value (draft-editing-session.ts), so it encloses the quote and signature too.
const DEFAULT_FONT_WRAPPER_RE = /^<div style="(?:font-family|font-size): [^>]*;">/;
// Blank lines the composer leaves between the user's text and the signature or quote
const TRAILING_BREAKS_RE = /(?:\s|<br\s*\/?>|<div>(?:\s|<br\s*\/?>)*<\/div>)+$/;

export type DraftBodyParts = {
  // Markup that must stay in front of `own` (the default-font wrapper), empty otherwise
  head: string;
  // What the user wrote: everything before the signature and the quoted reply
  own: string;
  // The signature, the quoted original and everything after, byte for byte
  tail: string;
};

// `head + own + tail` is always the original body. Only `own` is ever sent to the model or
// replaced; the signature and the quoted original in `tail` come back untouched.
export function splitDraftBody(
  body: string,
  plaintext = false,
  bareBlockquoteIsQuote = true
): DraftBodyParts {
  return plaintext
    ? splitPlaintextBody(body || '')
    : splitHtmlBody(body || '', bareBlockquoteIsQuote);
}

// The reply attribution carries the `gmail_quote` marker, but the editor's own serialization
// drops it from the blockquote: once the user deletes the attribution line of a reply or
// forward, the quote is only recognisable as a blockquote. In a new message a blockquote is
// something the user wrote.
function quoteStartIndex(html: string, bareBlockquoteIsQuote: boolean): number {
  const native = html.search(RegExpUtils.nativeQuoteStartRegex());
  if (native !== -1 || !bareBlockquoteIsQuote) return native;
  return html.search(/<blockquote[\s>]/i);
}

function splitHtmlBody(body: string, bareBlockquoteIsQuote: boolean): DraftBodyParts {
  const wrapper = DEFAULT_FONT_WRAPPER_RE.exec(body);
  const head = wrapper ? wrapper[0] : '';
  const rest = body.slice(head.length);

  let end = rest.length;
  if (head) {
    const close = rest.lastIndexOf('</div>');
    if (close !== -1 && !rest.slice(close + '</div>'.length).trim()) end = close;
  }

  const quoteIdx = quoteStartIndex(rest, bareBlockquoteIsQuote);
  const quoteStart = quoteIdx !== -1 && quoteIdx <= end ? quoteIdx : -1;
  // The signature is only looked for above the quote: its regex is greedy, so a quoted
  // Mailspring email carrying its own signature would otherwise be swallowed.
  const signature = RegExpUtils.mailspringSignatureRegex().exec(
    rest.slice(0, quoteStart === -1 ? end : quoteStart)
  );
  let cut = end;
  if (signature) {
    // The editor serializes the signature as `<div><signature>...</signature></div>`; the
    // opening divs around it belong to the signature, not to the user's text.
    const wrapper = /(?:<div(?:\s[^>]*)?>\s*)+$/.exec(rest.slice(0, signature.index));
    cut = wrapper ? wrapper.index : signature.index;
  } else if (quoteStart !== -1) cut = quoteStart;

  const ownWithBreaks = rest.slice(0, cut);
  const own = ownWithBreaks.replace(TRAILING_BREAKS_RE, '');
  return { head, own, tail: ownWithBreaks.slice(own.length) + rest.slice(cut) };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The line the draft factory writes above a plaintext forward, in the user's language
const forwardHeaderRegExp = () =>
  new RegExp(`^---------- ${escapeRegExp(localized('Forwarded Message'))} ---------[ \\t]*$`, 'm');
const BLANK_LINE_RE = /^[\s\u200b]*$/;

// Replies quote with "> " lines under an attribution ("On <date>, <name> wrote:", then a blank
// line) that the plaintext editor may have soft-wrapped onto several lines; forwards put a
// "---------- Forwarded Message ---------" header block above the quoted text.
function splitPlaintextBody(body: string): DraftBodyParts {
  const cuts = [body.length];
  const forward = forwardHeaderRegExp().exec(body);
  if (forward) cuts.push(forward.index);
  const quoted = /^>/m.exec(body);
  if (quoted) cuts.push(attributionStart(body, quoted.index));
  const cut = Math.min(...cuts);
  const ownWithBreaks = body.slice(0, cut);
  const own = ownWithBreaks.replace(/\s+$/, '');
  return { head: '', own, tail: ownWithBreaks.slice(own.length) + body.slice(cut) };
}

// Start of the attribution above the quoted line at `quoteStart`, or `quoteStart` itself when
// the lines above are not an attribution.
function attributionStart(body: string, quoteStart: number): number {
  // [start, end) of the line above the one starting at `lineStart`
  const lineAbove = (lineStart: number): [number, number] | null => {
    if (lineStart === 0) return null;
    const end = lineStart - 1;
    return [end === 0 ? 0 : body.lastIndexOf('\n', end - 1) + 1, end];
  };
  let line = lineAbove(quoteStart);
  while (line && BLANK_LINE_RE.test(body.slice(line[0], line[1]))) line = lineAbove(line[0]);
  if (!line || !/wrote:\s*$/.test(body.slice(line[0], line[1]))) return quoteStart;
  let start = line[0];
  // A soft-wrapped continuation line begins with a zero-width space
  while (start > 0 && body[start] === SOFT_NEWLINE[1]) start = lineAbove(start)?.[0] ?? 0;
  return start;
}

const NAMED_ENTITIES: { [name: string]: string } = {
  nbsp: ' ',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  amp: '&',
};

// One pass, so `&amp;#39;` decodes to `&#39;` and not on to an apostrophe
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] !== '#') return NAMED_ENTITIES[body.toLowerCase()] ?? match;
    const code =
      body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function htmlToText(html: string): string {
  return decodeEntities(
    html.replace(/<(?:br\s*\/?|\/div|\/p|\/li|\/h[1-6]|\/tr)>/gi, '\n').replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

function unwrapSoftNewlines(text: string): string {
  return text.split(SOFT_NEWLINE).join(' ');
}

function textToHtml(text: string): string {
  return `<div>${DOMUtils.escapeHTMLCharacters(text.trim()).replace(/\n/g, '<br/>')}</div>`;
}

function stripCodeFence(text: string): string {
  const fenced = /^\s*```[a-z]*[ \t]*\n([\s\S]*?)\n?```\s*$/i.exec(text);
  return fenced ? fenced[1] : text;
}

// Rewrites of an HTML draft are asked to return HTML. It is untrusted: sanitized, then cut back
// to the elements and attributes of the text the model was given.
function safeRewriteHtml(output: string, input: string): string {
  return restrictMarkupToInput(SanitizeTransformer.runSync(asHtml(output)), input);
}

// A model that ignores the HTML instruction answers in plain text: its paragraphs and line
// breaks become divs and <br/>; entities in it are left as they are.
function asHtml(output: string): string {
  const probe = document.createElement('template');
  probe.innerHTML = output;
  if (probe.content.children.length) return output;
  return output
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => `<div>${paragraph.trim().replace(/\n/g, '<br/>')}</div>`)
    .join('');
}

// Compared on text alone: the editor re-serializes markup between the start and the end of a
// run without the user having typed anything.
function comparableText(parts: DraftBodyParts, plaintext: boolean): string {
  return (plaintext ? unwrapSoftNewlines(parts.own) : htmlToText(parts.own)).replace(/\s+/g, '');
}

function abortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

export type DraftSelection = { html: string };

export type CommandRequest = {
  key: CommandKey;
  draft: {
    plaintext?: boolean;
    threadId?: string;
    replyToHeaderMessageId?: string;
    forwardedHeaderMessageId?: string;
    from?: Array<{ name?: string; email?: string }>;
  };
  // Read again once the model answers, so edits made while it worked outside the replaced
  // text (the quote, the signature) survive.
  currentBody: () => string;
  // The selected fragment of an HTML draft; rewrite commands then change only that
  selection?: DraftSelection | null;
  signal?: AbortSignal;
};

export type CommandResult = { body: string } | { selectionHtml: string };

export async function runComposerCommand(req: CommandRequest): Promise<CommandResult> {
  const { key, draft, signal } = req;
  const plaintext = !!draft.plaintext;
  const from = draft.from?.[0];
  const sender: SenderIdentity | undefined = from
    ? { name: from.name || '', email: from.email || '' }
    : undefined;
  const quoted = !!(draft.replyToHeaderMessageId || draft.forwardedHeaderMessageId);
  const split = () => splitDraftBody(req.currentBody(), plaintext, quoted);
  const before = split();
  const throwIfAborted = () => {
    if (signal?.aborted) throw abortError();
  };

  // Replaces the user's own text. Text typed into it while the model worked is not overwritten.
  const finish = (newOwn: string): CommandResult => {
    const now = split();
    if (comparableText(now, plaintext) !== comparableText(before, plaintext)) {
      throw new Error(
        localized('The draft text changed while the AI was working, so nothing was replaced.')
      );
    }
    return { body: now.head + (plaintext ? wrapPlaintext(newOwn) : newOwn) + now.tail };
  };

  if (key === 'nextline') {
    const suggestion = await suggestNextLine(
      plaintext ? unwrapSoftNewlines(before.own) : before.own,
      sender,
      signal
    );
    throwIfAborted();
    const now = split();
    if (plaintext) {
      const gap = now.own && !/\s$/.test(now.own) ? ' ' : '';
      return { body: now.head + wrapPlaintext(now.own + gap + suggestion) + now.tail };
    }
    const html = `<span>${DOMUtils.escapeHTMLCharacters(suggestion).replace(/\n/g, '<br/>')}</span>`;
    return { body: now.head + now.own + html + now.tail };
  }

  if (key === 'reply') {
    const thread = draft.threadId ? await DatabaseStore.find(Thread, draft.threadId) : null;
    const threadMessages = await loadThreadMessages(thread, { excludeDrafts: true });
    throwIfAborted();
    const notes = plaintext ? unwrapSoftNewlines(before.own) : htmlToText(before.own);
    const messages = buildReplyPrompt({
      threadMessages,
      instruction: AIConfig.getComposerInstruction('reply'),
      notes,
      sender,
    });
    const reply = stripCodeFence(await AIService.chat({ messages, signal })).trim();
    throwIfAborted();
    return finish(plaintext ? reply : textToHtml(reply));
  }

  const style = key as RewriteKey;
  const selected = !plaintext && req.selection ? req.selection.html : null;
  const input = selected ?? (plaintext ? unwrapSoftNewlines(before.own) : before.own);
  if (!(plaintext ? input : htmlToText(input)).trim()) {
    throw new Error(localized('There is no text to change. Write something first.'));
  }
  const messages = buildRewritePrompt({
    text: input,
    style,
    instruction: AIConfig.getComposerInstruction(style),
    isHtml: !plaintext,
    sender,
  });
  const output = stripCodeFence(await AIService.chat({ messages, signal }));
  throwIfAborted();
  if (selected !== null) return { selectionHtml: safeRewriteHtml(output, selected) };
  return finish(plaintext ? output.trim() : safeRewriteHtml(output, input));
}

type State = {
  open: boolean;
  busy: boolean;
  menuStyle: React.CSSProperties | null;
  activeIndex: number;
};

export default class AIComposerAssist extends React.Component<any, State> {
  static displayName = 'AIComposerAssist';
  state: State = { open: false, busy: false, menuStyle: null, activeIndex: 0 };
  private _rootRef = React.createRef<HTMLDivElement>();
  private _btnRef = React.createRef<HTMLButtonElement>();
  private _itemRefs: Array<HTMLDivElement | null> = [];
  private _abort: AbortController | null = null;
  private _selection: SelectionSnapshot | null = null;

  componentDidMount() {
    document.addEventListener('click', this._onDocClick);
    document.addEventListener('keydown', this._onKeyDown, true);
  }

  componentDidUpdate(_prevProps: any, prevState: State) {
    const { open, activeIndex } = this.state;
    if (open && (!prevState.open || prevState.activeIndex !== activeIndex)) {
      this._itemRefs[activeIndex]?.focus();
    }
  }

  componentWillUnmount() {
    document.removeEventListener('click', this._onDocClick);
    document.removeEventListener('keydown', this._onKeyDown, true);
    this._abort?.abort();
    this._abort = null;
  }

  _onDocClick = () => {
    if (this.state.open) this._closeMenu();
  };

  _closeMenu() {
    this.setState({ open: false, menuStyle: null });
  }

  // Escape is bound to closing the composer (core:pop-sheet), so the keys this menu and a
  // running command own are consumed before the keymap sees them.
  _onKeyDown = (e: KeyboardEvent) => {
    const consume = () => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };

    if (this.state.busy) {
      const composer = this._rootRef.current?.closest('.composer-outer-wrap');
      const target = e.target as Node;
      // With nothing focused the key would reach core:pop-sheet and close the composer
      const unfocused = target === document.body || target === document.documentElement;
      if (e.key === 'Escape' && (!composer || unfocused || composer.contains(target))) {
        consume();
        this._cancel();
      }
      return;
    }
    if (!this.state.open) return;

    const last = COMPOSER_COMMANDS.length - 1;
    const { activeIndex } = this.state;
    switch (e.key) {
      case 'ArrowDown':
        this.setState({ activeIndex: activeIndex >= last ? 0 : activeIndex + 1 });
        break;
      case 'ArrowUp':
        this.setState({ activeIndex: activeIndex <= 0 ? last : activeIndex - 1 });
        break;
      case 'Home':
        this.setState({ activeIndex: 0 });
        break;
      case 'End':
        this.setState({ activeIndex: last });
        break;
      case 'Enter':
      case ' ':
        this._run(COMPOSER_COMMANDS[activeIndex].key);
        break;
      case 'Escape':
        this._closeMenu();
        this._btnRef.current?.focus();
        break;
      case 'Tab':
        this._closeMenu();
        return;
      default:
        return;
    }
    consume();
  };

  _toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (this.state.busy) {
      this._cancel();
      return;
    }
    if (this.state.open) {
      this._closeMenu();
      return;
    }
    const rect = this._btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    this._selection = this.props.draft?.plaintext ? null : snapshotSelection(this.props.session);
    // Use position:fixed coords so the menu escapes any overflow:hidden or
    // CSS-transform ancestor in the composer panel layout.
    this.setState({
      open: true,
      activeIndex: 0,
      menuStyle: {
        position: 'fixed',
        bottom: window.innerHeight - rect.top,
        left: rect.left,
        zIndex: 9999,
      },
    });
  };

  // Focus stays in the composer once the menu has taken it: Escape-to-cancel is only seen, and
  // only consumed, while the key event starts inside the composer.
  _returnFocusToComposer() {
    const editor = this.props.session?._mountedEditor;
    if (editor) editor.focus();
    else this._btnRef.current?.focus();
  }

  _cancel = () => {
    const controller = this._abort;
    if (!controller) return;
    this._abort = null;
    controller.abort();
    this.setState({ busy: false });
  };

  _run = async (key: CommandKey) => {
    const selection = REWRITE_KEYS.includes(key) ? this._selection : null;
    this._selection = null;
    this._returnFocusToComposer();
    this._closeMenu();
    if (!(await ensurePrivacyNoticeAccepted())) return;

    const controller = new AbortController();
    this._abort = controller;
    this.setState({ busy: true });
    const { draft, session } = this.props;
    try {
      const result = await runComposerCommand({
        key,
        draft,
        currentBody: () => this.props.draft.body || '',
        selection: selection && { html: selection.html },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if ('body' in result) {
        session.changes.add({ body: result.body });
      } else if (!replaceSnapshot(session, selection, result.selectionHtml)) {
        AppEnv.showErrorDialog(
          localized('The selection changed while the AI was working, so nothing was replaced.')
        );
      }
    } catch (err: any) {
      if (!controller.signal.aborted) AppEnv.showErrorDialog(err.message || String(err));
    } finally {
      if (this._abort === controller) {
        this._abort = null;
        this.setState({ busy: false });
      }
    }
  };

  render() {
    const { open, busy, menuStyle, activeIndex } = this.state;

    let flatIndex = 0;
    const menu =
      open && menuStyle ? (
        <div
          className="ai-assist-menu"
          role="menu"
          aria-label={localized('AI assist')}
          style={menuStyle}
        >
          {COMPOSER_COMMAND_GROUPS.map((group, groupIdx) => (
            <React.Fragment key={group.label}>
              {groupIdx > 0 ? <div className="divider" role="separator" /> : null}
              <div role="group" aria-label={localized(group.label)}>
                {group.commands.map((c) => {
                  const idx = flatIndex++;
                  return (
                    <div
                      key={c.key}
                      ref={(el) => (this._itemRefs[idx] = el)}
                      className={idx === activeIndex ? 'item active' : 'item'}
                      role="menuitem"
                      tabIndex={-1}
                      onMouseEnter={() => this.setState({ activeIndex: idx })}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        this._run(c.key);
                      }}
                    >
                      {localized(c.label)}
                    </div>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
        </div>
      ) : null;

    return (
      <div className="composer-ai-assist" ref={this._rootRef}>
        <button
          ref={this._btnRef}
          className={busy ? 'btn btn-toolbar ai-assist-cancel' : 'btn btn-toolbar'}
          title={busy ? localized('Cancel the running AI command') : localized('AI assist')}
          aria-haspopup={busy ? undefined : 'menu'}
          aria-expanded={busy ? undefined : open}
          onMouseDown={(e) => e.preventDefault()}
          onClick={this._toggle}
        >
          {busy ? (
            <>
              <span className="ai-assist-spinner" aria-hidden="true">
                <span className="dot" />
                <span className="dot" />
                <span className="dot" />
              </span>
              {localized('Cancel')}
            </>
          ) : (
            localized('AI')
          )}
        </button>
        {menu ? ReactDOM.createPortal(menu, document.body) : null}
      </div>
    );
  }
}
