// Rendu Markdown sécurisé (marked + DOMPurify) avec barre d'outils sur les blocs de code.
import { h } from './util.js';
import { bus } from './store.js';

const looksLikeTool = (src) => /^\s*NAME\s*=/m.test(src) && /def\s+run\s*\(/.test(src);

export function renderMarkdown(el, text) {
  const dirty = window.marked.parse(text, { gfm: true, breaks: true, async: false });
  const clean = window.DOMPurify.sanitize(dirty);
  const tpl = document.createElement('template');
  tpl.innerHTML = clean;

  for (const a of tpl.content.querySelectorAll('a[href]')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }

  for (const pre of tpl.content.querySelectorAll('pre')) {
    const code = pre.querySelector('code');
    if (!code) continue;
    const lang = (code.className.match(/language-([\w+-]+)/) || [])[1] || 'texte';
    const src = code.textContent;
    const copy = h('button', { type: 'button' }, 'Copier');
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(src); copy.textContent = 'Copié'; } catch { copy.textContent = 'Impossible'; }
      setTimeout(() => { copy.textContent = 'Copier'; }, 1400);
    });
    const add = looksLikeTool(src)
      ? h('button', { type: 'button', class: 'add', onclick: () => bus.dispatchEvent(new CustomEvent('open-editor', { detail: { source: src } })) }, 'Ajouter comme outil')
      : null;
    const wrap = h('div', { class: 'codeblock' }, h('div', { class: 'bar' }, h('span', { class: 'lang' }, lang), add, copy));
    pre.replaceWith(wrap);
    wrap.append(pre);
  }
  el.replaceChildren(tpl.content);
}

// ── séparation raisonnement / réponse ──
export function splitReasoning(raw) {
  let thinking = '';
  let open = false;
  let visible = raw.replace(/<think>([\s\S]*?)<\/think>/g, (_, t) => { thinking += t; return ''; });
  const i = visible.indexOf('<think>');
  if (i >= 0) { thinking += visible.slice(i + 7); visible = visible.slice(0, i); open = true; }
  const j = visible.indexOf('</think>'); // certains modèles n'écrivent que la balise fermante
  if (j >= 0) { thinking += visible.slice(0, j); visible = visible.slice(j + 8); }
  visible = visible.replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '');
  return { thinking: thinking.trim(), visible: visible.trim(), open };
}
