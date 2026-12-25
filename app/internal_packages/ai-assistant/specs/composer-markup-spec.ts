import { restrictMarkupToInput } from '../lib/composer-markup';

describe('restrictMarkupToInput', () => {
  const INPUT = '<div>Read <a href="https://x.test/a" title="t">this</a> now</div>';

  it('keeps formatting and a link that was in the input, with its exact href', () => {
    const out = restrictMarkupToInput(
      '<div>Read <b>this</b> <a href="https://x.test/a" title="t">link</a></div><ul><li>x</li></ul>',
      INPUT
    );
    expect(out).toBe(
      '<div>Read <b>this</b> <a href="https://x.test/a" title="t">link</a></div><ul><li>x</li></ul>'
    );
  });

  it('keeps the text of a link whose href was not in the input and drops the link', () => {
    expect(restrictMarkupToInput('<a href="https://evil.test">click</a>', INPUT)).toBe('click');
    expect(restrictMarkupToInput('<a href="https://x.test/a/other">click</a>', INPUT)).toBe(
      'click'
    );
  });

  it('drops images the input did not have and keeps the ones it had', () => {
    expect(restrictMarkupToInput('a<img src="https://evil.test/p.png">b', INPUT)).toBe('ab');
    const withImage = '<img src="cid:logo" alt="logo">';
    expect(restrictMarkupToInput('<img src="cid:logo" alt="logo">', withImage)).toBe(withImage);
    expect(restrictMarkupToInput('<img src="https://evil.test/p.png" alt="logo">', withImage)).toBe(
      ''
    );
  });

  it('drops event handlers, styles and classes the input did not have', () => {
    expect(
      restrictMarkupToInput(
        '<div onclick="x()" style="background:url(//e.test)" class="y">t</div>',
        INPUT
      )
    ).toBe('<div>t</div>');
  });

  it('keeps an attribute value the input carried', () => {
    const input = '<div style="text-align: center">c</div>';
    expect(restrictMarkupToInput(input, input)).toBe(input);
  });

  it('drops form controls, blockquotes and signature or quote markup', () => {
    const out = restrictMarkupToInput(
      '<form action="https://e.test"><input name="a"><button>Go</button>label</form>' +
        '<blockquote>q</blockquote><signature id="s">Sig</signature>' +
        '<div class="gmail_quote gmail_quote_attribution keep">z</div><style>p{}</style>',
      INPUT
    );
    expect(out).not.toMatch(/<(form|input|button|blockquote|signature|style)/);
    expect(out).not.toContain('gmail_quote');
    expect(out).toContain('label');
    expect(out).toContain('q');
    expect(out).not.toContain('Sig');
  });

  it('keeps a blockquote only when the input had one', () => {
    const input = '<blockquote>mine</blockquote>';
    expect(restrictMarkupToInput('<blockquote>mine</blockquote>', input)).toBe(input);
  });
});
