import type { Block, Document, Editor, Node, Range, RangeType } from 'slate';

// Loaded on first use: pulling in the composer editor loads Slate, which windows that never
// run a selection command should not pay for.
const composerSupport = () =>
  require('mailspring-component-kit')
    .ComposerSupport as typeof import('mailspring-component-kit').ComposerSupport;

export type SelectionSession = {
  _mountedEditor: Editor | null;
  applyMountedEditorValue(): void;
};

export type SelectionSnapshot = { range: Range; text: string; html: string };

const isSignatureBlock = (n: Node) =>
  n.object === 'block' &&
  n.type === 'uneditable' &&
  String(n.data.get('html') || '').startsWith('<signature ');

// A triple click or a shift-selection down a line ends at offset 0 of the next block, and a
// selection made upwards starts at the end of the previous one. Pull both edges back inside
// the text the user actually highlighted, or the next block (often the signature) would count
// as selected.
// The typings widen every Range move to the Range | Selection | Decoration union; a Range
// stays a Range at runtime.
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
  const selection = trimEmptyEdges(document, raw.toRange() as Range);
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
    html: ComposerSupport.Conversion.convertToHTML(
      require('slate').Value.create({ document: fragment })
    ),
  };
}

// False when the document no longer holds the text that was selected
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
  editor.select(snapshot.range);
  editor.insertFragment(composerSupport().Conversion.convertFromHTML(html).document);
  editor.focus();
  session.applyMountedEditorValue();
  return true;
}
