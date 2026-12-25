import { List } from 'immutable';
import type * as Slate from 'slate';
import type { Block, Document, Editor, Inline, Node, Range, Text } from 'slate';
import type * as ComponentKit from 'mailspring-component-kit';

// Loaded on first use: pulling in the composer editor loads Slate, which windows that never
// run a selection command should not pay for.
const composerSupport = () =>
  require('mailspring-component-kit').ComposerSupport as typeof ComponentKit.ComposerSupport;
const slate = () => require('slate') as typeof Slate;

export type SelectionSession = {
  _mountedEditor: Editor | null;
  applyMountedEditorValue(): void;
};

export type SelectionSnapshot = { range: Range; text: string; html: string };

const isSignatureBlock = (n: Node) =>
  n.object === 'block' &&
  n.type === 'uneditable' &&
  String(n.data.get('html') || '').startsWith('<signature ');

// The typings widen every Range move to the Range | Selection | Decoration union; a Range
// stays a Range at runtime.
//
// A triple click or a shift-selection down a line ends at offset 0 of the next block, and a
// selection made upwards starts at the end of the previous one. Pull both edges back inside
// the text the user actually highlighted, or the next block (often the signature) would count
// as selected.
function trimEmptyEdges(document: Document, range: Range): Range {
  let trimmed = range;
  while (!trimmed.isCollapsed && trimmed.end.offset === 0) {
    const previous = document.getPreviousText(trimmed.end.key);
    if (!previous) break;
    trimmed = trimmed.moveEndTo(previous.key, previous.text.length) as Range;
  }
  while (
    !trimmed.isCollapsed &&
    trimmed.start.offset === document.getDescendant(trimmed.start.key).text.length
  ) {
    const next = document.getNextText(trimmed.start.key);
    if (!next) break;
    trimmed = trimmed.moveStartTo(next.key, 0) as Range;
  }
  return trimmed;
}

// Spaces at either edge stay outside the replaced text: converting the model's HTML collapses
// leading and trailing whitespace, which would glue the result to the neighbouring words.
function trimWhitespaceEdges(document: Document, range: Range): Range {
  let trimmed = range;
  const startText = document.getDescendant(trimmed.start.key).text;
  const stopAt = trimmed.start.key === trimmed.end.key ? trimmed.end.offset : startText.length;
  let startOffset = trimmed.start.offset;
  while (startOffset < stopAt && /\s/.test(startText[startOffset])) startOffset += 1;
  if (startOffset !== trimmed.start.offset) {
    trimmed = trimmed.moveStartTo(trimmed.start.key, startOffset) as Range;
  }
  const endText = document.getDescendant(trimmed.end.key).text;
  const floor = trimmed.start.key === trimmed.end.key ? trimmed.start.offset : 0;
  let endOffset = trimmed.end.offset;
  while (endOffset > floor && /\s/.test(endText[endOffset - 1])) endOffset -= 1;
  if (endOffset !== trimmed.end.offset) {
    trimmed = trimmed.moveEndTo(trimmed.end.key, endOffset) as Range;
  }
  return trimmed;
}

// The selection is read when the menu opens, because the editor loses focus to the menu.
// A selection that touches the quoted original or the signature is ignored, so the command
// then works on the whole of the user's own text.
export function snapshotSelection(session: SelectionSession): SelectionSnapshot | null {
  const editor = session._mountedEditor;
  if (!editor) return null;
  const ComposerSupport = composerSupport();
  const { isQuoteNode } = ComposerSupport.BaseBlockPlugins;
  const { document, selection: raw } = editor.value;
  if (!raw || raw.isUnset || raw.isCollapsed) return null;
  let selection = trimEmptyEdges(document, raw.toRange() as Range);
  selection = trimEmptyEdges(document, trimWhitespaceEdges(document, selection));
  if (selection.isCollapsed) return null;

  const touchesProtected = document
    .getLeafBlocksAtRange(selection)
    .some(
      (b: Block) =>
        isSignatureBlock(b) || isQuoteNode(b) || document.getAncestors(b.key).some(isQuoteNode)
    );
  if (touchesProtected) return null;

  const fragment = document.getFragmentAtRange(selection);
  if (!fragment.text.trim()) return null;
  return {
    range: selection,
    text: fragment.text,
    html: ComposerSupport.Conversion.convertToHTML(slate().Value.create({ document: fragment })),
  };
}

type Inlines = Array<Text | Inline>;

const inlinesOf = (block: Block) => block.nodes.toArray() as Inlines;

// A document of one plain block holding `inlines`. Inserted in the middle of a block, Slate
// merges its content into that block; the block type of the fragment never reaches the draft.
function inlineFragment(inlines: Inlines): Document {
  const { Block: SlateBlock, Document: SlateDocument, Text: SlateText } = slate();
  return SlateDocument.create({
    nodes: [
      SlateBlock.create({
        type: 'div',
        nodes: List<Node>(inlines.length ? inlines : [SlateText.create('')]),
      }),
    ],
  });
}

function joinedInlines(blocks: Block[]): Inlines {
  const { Text: SlateText } = slate();
  const joined: Inlines = [];
  blocks.forEach((block, i) => {
    if (i > 0) joined.push(SlateText.create(' '));
    joined.push(...inlinesOf(block));
  });
  return joined;
}

// The part of `range` that lies in `block`
function rangeWithinBlock(range: Range, block: Block, index: number, count: number): Range {
  const { Range: SlateRange } = slate();
  const first = block.getFirstText();
  const last = block.getLastText();
  const start = index === 0 ? range.start : { key: first.key, offset: 0 };
  const end = index === count - 1 ? range.end : { key: last.key, offset: last.text.length };
  return SlateRange.create({
    anchor: { key: start.key, offset: start.offset },
    focus: { key: end.key, offset: end.offset },
  } as Parameters<typeof SlateRange.create>[0]);
}

function coversBlock(block: Block, range: Range): boolean {
  const first = block.getFirstText();
  const last = block.getLastText();
  return (
    range.start.key === first.key &&
    range.start.offset === 0 &&
    range.end.key === last.key &&
    range.end.offset === last.text.length
  );
}

// Slate turns a fragment inserted over a whole block into a block of its own, outside the
// list or other wrapper of the original; a block the selection covers entirely therefore
// gets its content swapped in place, keeping its type and place.
function replaceWithin(editor: Editor, block: Block, range: Range, inlines: Inlines) {
  if (coversBlock(block, range)) {
    const { Text: SlateText } = slate();
    const content = inlines.length ? inlines : [SlateText.create('')];
    editor.replaceNodeByKey(block.key, block.set('nodes', List<Node>(content)) as Block);
  } else {
    editor.select(range);
    editor.insertFragment(inlineFragment(inlines));
  }
}

// Puts the model's result into the selected text, inside the blocks the user selected: a
// word in a list item stays in that item, and whole list items stay list items. Selected
// block i is replaced by result block i; when the counts differ the result is merged into the
// first selected block as one run of text and the other selected text is removed.
// False when the document no longer holds the text that was selected.
export function replaceSnapshot(
  session: SelectionSession,
  snapshot: SelectionSnapshot,
  html: string
): boolean {
  const editor = session._mountedEditor;
  if (!editor) return false;
  const { document } = editor.value;
  const { start, end } = snapshot.range;
  if (!document.hasDescendant(start.key) || !document.hasDescendant(end.key)) return false;
  if (document.getFragmentAtRange(snapshot.range).text !== snapshot.text) return false;

  const results = composerSupport().Conversion.convertFromHTML(html).document.getBlocks().toArray();
  const selected = document.getLeafBlocksAtRange(snapshot.range).toArray();
  const count = selected.length;
  const within = (i: number) => rangeWithinBlock(snapshot.range, selected[i], i, count);

  if (count > 1 && results.length === count) {
    for (let i = count - 1; i >= 0; i--) {
      replaceWithin(editor, selected[i], within(i), inlinesOf(results[i]));
    }
  } else {
    for (let i = count - 1; i >= 1; i--) {
      if (coversBlock(selected[i], within(i))) {
        editor.removeNodeByKey(selected[i].key);
      } else {
        editor.select(within(i));
        editor.delete();
      }
    }
    replaceWithin(editor, selected[0], within(0), joinedInlines(results));
  }
  editor.focus();
  session.applyMountedEditorValue();
  return true;
}
