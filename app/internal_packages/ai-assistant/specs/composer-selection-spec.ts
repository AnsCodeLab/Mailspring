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

  describe('structure', () => {
    const LIST_BODY =
      '<div>Hello brave world</div><ul><li>item one</li><li>item two</li><li>item three</li></ul>';
    const firstBlockText = () => editor.value.document.getBlocks().first().text;
    const itemTexts = () =>
      editor.value.document
        .getBlocks()
        .toArray()
        .filter((b) => b.type !== 'div')
        .map((b) => b.text);
    const load = (html: string) => {
      editor = new Editor({ value: ComposerSupport.Conversion.convertFromHTML(html) });
      session = { _mountedEditor: editor, applyMountedEditorValue: jasmine.createSpy('apply') };
    };

    it('keeps the spaces around the replaced word when the selection includes one', () => {
      select('Hello', 6, 'Hello', 12); // "brave "
      const snapshot = snapshotSelection(session);
      expect(snapshot.text).toBe('brave');
      replaceSnapshot(session, snapshot, '<div>BOLD</div>');
      expect(firstBlockText()).toBe('Hello BOLD world');
    });

    it('keeps spaces when the selection starts on one', () => {
      select('Hello', 5, 'Hello', 11); // " brave"
      const snapshot = snapshotSelection(session);
      replaceSnapshot(session, snapshot, '<div>BOLD</div>');
      expect(firstBlockText()).toBe('Hello BOLD world');
    });

    it('replaces a word inside a list item without nesting a list', () => {
      load(LIST_BODY);
      select('item one', 5, 'item one', 8); // "one"
      const snapshot = snapshotSelection(session);
      expect(snapshot.text).toBe('one');
      replaceSnapshot(session, snapshot, '<ul><li>ONE</li></ul>');
      const html = ComposerSupport.Conversion.convertToHTML(editor.value);
      expect(itemTexts()).toEqual(['item ONE', 'item two', 'item three']);
      expect((html.match(/<ul/g) || []).length).toBe(1);
    });

    it('replaces two whole list items by two items, not an empty bullet with a nested list', () => {
      load(LIST_BODY);
      select('item one', 0, 'item two', 8);
      const snapshot = snapshotSelection(session);
      replaceSnapshot(session, snapshot, '<ul><li>First</li><li>Second</li></ul>');
      const html = ComposerSupport.Conversion.convertToHTML(editor.value);
      expect(itemTexts()).toEqual(['First', 'Second', 'item three']);
      expect((html.match(/<ul/g) || []).length).toBe(1);
      expect((html.match(/<li/g) || []).length).toBe(3);
    });

    it('merges the result into the first block when the block counts differ', () => {
      load(LIST_BODY);
      select('item one', 0, 'item two', 8);
      const snapshot = snapshotSelection(session);
      replaceSnapshot(session, snapshot, '<div>Only one result block</div>');
      expect(itemTexts()).toEqual(['Only one result block', 'item three']);
    });

    it('is undone in one step', () => {
      const before = ComposerSupport.Conversion.convertToHTML(editor.value);
      select('Hello', 6, 'Hello', 11);
      const snapshot = snapshotSelection(session);
      replaceSnapshot(session, snapshot, '<b>bold</b>');
      expect(ComposerSupport.Conversion.convertToHTML(editor.value)).not.toBe(before);
      editor.undo();
      expect(ComposerSupport.Conversion.convertToHTML(editor.value)).toBe(before);
    });
  });
});
