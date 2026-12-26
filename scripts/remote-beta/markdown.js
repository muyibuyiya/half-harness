import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfm } from 'micromark-extension-gfm';
import { gfmFromMarkdown } from 'mdast-util-gfm';

const tags = {
  paragraph: 'p',
  strong: 'strong',
  emphasis: 'em',
  delete: 'del',
  inlineCode: 'code',
  code: 'pre',
  blockquote: 'blockquote',
  listItem: 'li',
  table: 'table',
  tableRow: 'tr',
  tableCell: 'td',
  break: 'br',
  thematicBreak: 'hr',
};
// Only construct known elements. No links, external images, raw HTML or Markdown attributes.
function append(root, node, depth = 0) {
  if (depth > 36) throw Error('deep markdown');
  if (node.type === 'image' || node.type === 'imageReference') {
    root.append(node.alt || '图片');
    return;
  }
  const tag =
    node.type === 'heading'
      ? 'h' + Math.min(6, node.depth + 1)
      : node.type === 'list'
        ? node.ordered
          ? 'ol'
          : 'ul'
        : Object.hasOwn(tags, node.type)
          ? tags[node.type]
          : null;
  if (tag === 'table') {
    const wrapper = document.createElement('div');
    wrapper.className = 'tableScroll';
    root.append(wrapper);
    root = wrapper;
  }
  const el = tag ? document.createElement(tag) : root;
  if (tag) root.append(el);
  if (typeof node.value === 'string') el.append(node.value);
  for (const child of node.children || []) append(el, child, depth + 1);
}
export function render(root, text) {
  const fragment = document.createDocumentFragment();
  try {
    append(fragment, fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }));
    root.replaceChildren(fragment);
  } catch {
    root.textContent = text;
  }
}
