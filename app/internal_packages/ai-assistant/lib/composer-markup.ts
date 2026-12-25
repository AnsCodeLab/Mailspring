// Elements that never survive in a rewrite, whatever the input held: they load resources, run
// code, or collect input.
const DROP_WITH_CONTENT = new Set([
  'script',
  'style',
  'link',
  'meta',
  'base',
  'iframe',
  'frame',
  'object',
  'embed',
  'svg',
  'math',
  'video',
  'audio',
  'source',
  'template',
  'noscript',
  'input',
  'button',
  'select',
  'option',
  'textarea',
  'signature',
]);
// Dropped around their content: the text stays, the element does not
const UNWRAP = new Set(['form', 'label', 'fieldset', 'legend']);
// Formatting a rewrite may reorganise freely
const STRUCTURAL = new Set([
  'div',
  'p',
  'br',
  'span',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'code',
  'hr',
  'font',
]);

function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
}

function inputVocabulary(input: HTMLElement) {
  const tags = new Set<string>();
  const attrs = new Set<string>();
  for (const el of Array.from(input.querySelectorAll('*'))) {
    tags.add(el.tagName.toLowerCase());
    for (const a of Array.from(el.attributes)) attrs.add(`${a.name}\u0000${a.value}`);
  }
  return { tags, attrs };
}

// What the model returns for a rewrite is untrusted: text it was given may have told it to add
// an image, a link or a quoted block. After the sanitizer, keep only the elements and
// attributes the text it was given already had (plus plain formatting): no new images, links,
// form controls, blockquotes or signature/quote markup. A link that was in the input keeps its
// exact href.
export function restrictMarkupToInput(outputHtml: string, inputHtml: string): string {
  const { tags, attrs } = inputVocabulary(parse(inputHtml));
  const root = parse(outputHtml);

  const visit = (parent: Element) => {
    for (const el of Array.from(parent.children)) {
      const tag = el.tagName.toLowerCase();
      const allowed = (STRUCTURAL.has(tag) || tags.has(tag)) && tag !== 'signature';
      if (DROP_WITH_CONTENT.has(tag) || (tag === 'img' && !allowed)) {
        el.remove();
        continue;
      }
      visit(el);
      if (!allowed || UNWRAP.has(tag)) {
        el.replaceWith(...Array.from(el.childNodes));
        continue;
      }
      for (const a of Array.from(el.attributes)) {
        if (!attrs.has(`${a.name}\u0000${a.value}`)) el.removeAttribute(a.name);
      }
      if (tag === 'img' && !el.getAttribute('src')) el.remove();
      if (tag === 'a' && !el.getAttribute('href')) el.replaceWith(...Array.from(el.childNodes));
    }
  };
  visit(root);

  for (const el of Array.from(root.querySelectorAll('[class*="gmail_quote"]'))) {
    el.setAttribute(
      'class',
      el
        .getAttribute('class')
        .split(/\s+/)
        .filter((c) => !c.startsWith('gmail_quote'))
        .join(' ')
    );
  }
  return root.innerHTML;
}
