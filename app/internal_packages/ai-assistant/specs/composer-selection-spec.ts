import { Editor } from 'slate';
import { ComposerSupport } from 'mailspring-component-kit';
import { replaceSnapshot, snapshotSelection } from '../lib/composer-selection';

const BODY =
  '<div>Hello brave world</div><div>Second line</div>' +
  '<div class="gmail_quote_attribution">On Jan 1, Bob wrote:</div>' +
  '<blockquote class="gmail_quote"><div>Quoted words</div></blockquote>';

describe('composer selection', () => {
  let editor: Editor;
  let session: { _mountedEditor: Editor; applyMountedEditorValue: jasmine.Spy };

  const textKeyContaining = (needle: string) =>
    editor.value.document.getTexts().find((t) => t.text.includes(needle)).key;
  const select = (fromNeedle: string, from: number, toNeedle: string, to: number) => {
    editor.moveTo(textKeyContaining(fromNeedle), from).moveFocusTo(textKeyContaining(toNeedle), to);
  };
  const bodyHtml = () => ComposerSupport.Conversion.convertToHTML(editor.value);

  beforeEach(() => {
    editor = new Editor({ value: ComposerSupport.Conversion.convertFromHTML(BODY) });
    session = { _mountedEditor: editor, applyMountedEditorValue: jasmine.createSpy('apply') };
  });

  it('captures a selection inside the user text as HTML', () => {
    select('Hello', 6, 'Hello', 11);
    const snapshot = snapshotSelection(session);
    expect(snapshot.text).toBe('brave');
    expect(snapshot.html).toContain('brave');
    expect(snapshot.html).not.toContain('Quoted');
  });

  it('does not count the next block when the selection ends at its very start', () => {
    select('Second', 0, 'Quoted', 0);
    expect(snapshotSelection(session)).toBeNull();
    select('Hello', 6, 'Second', 0);
    const snapshot = snapshotSelection(session);
    expect(snapshot.text).toBe('brave world');
    expect(snapshot.html).not.toContain('Second');
  });

  it('ignores a collapsed selection', () => {
    editor.moveTo(textKeyContaining('Hello'), 3);
    expect(snapshotSelection(session)).toBeNull();
  });

  it('ignores a selection that reaches into the quoted original', () => {
    select('Second', 0, 'Quoted', 6);
    expect(snapshotSelection(session)).toBeNull();
  });

  it('ignores a selection inside the quoted original', () => {
    select('Quoted', 0, 'Quoted', 6);
    expect(snapshotSelection(session)).toBeNull();
  });

  it('replaces only the selected text and leaves the quote alone', () => {
    select('Hello', 6, 'Hello', 11);
    const snapshot = snapshotSelection(session);
    expect(replaceSnapshot(session, snapshot, '<b>bold</b>')).toBe(true);
    const html = bodyHtml();
    expect(html).toContain('bold');
    expect(html).not.toContain('brave');
    expect(html).toContain('Hello ');
    expect(html).toContain('Second line');
    expect(html).toContain('Quoted words');
    expect(session.applyMountedEditorValue).toHaveBeenCalled();
  });

  it('replaces nothing when the selected text changed in the meantime', () => {
    select('Hello', 6, 'Hello', 11);
    const snapshot = snapshotSelection(session);
    editor.select(snapshot.range).insertText('quick');
    const before = bodyHtml();
    expect(replaceSnapshot(session, snapshot, '<b>bold</b>')).toBe(false);
    expect(bodyHtml()).toBe(before);
  });
});
