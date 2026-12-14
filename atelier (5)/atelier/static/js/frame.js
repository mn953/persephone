// Affiche le HTML renvoyé par un outil dans un cadre isolé : il ne peut ni lire Atelier, ni appeler son API.
import { h } from './util.js';

export function htmlFrame(html, { fill = false } = {}) {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  const dark = cs.colorScheme.includes('dark');
  const doc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{--fg:${v('--fg')};--muted:${v('--muted')};--line:${v('--line')};--accent:${v('--accent')};--bg:${v('--surface')};--surface:${v('--surface-2')};color-scheme:${dark ? 'dark' : 'light'}}
html,body{margin:0;background:transparent;color:var(--fg);font:14px/1.45 system-ui,sans-serif}</style>
<script>window.ATELIER_FILL=${fill}<\/script>
${html}
<script>(function(){function s(){parent.postMessage({atelierHeight:document.documentElement.getBoundingClientRect().height},'*')}
new ResizeObserver(s).observe(document.documentElement);addEventListener('load',s);s()})()<\/script>`;
  return h('iframe', { class: fill ? 'card-frame fill' : 'card-frame', sandbox: 'allow-scripts', srcdoc: doc, title: "Résultat de l'outil" });
}

window.addEventListener('message', (e) => {
  const height = e.data && e.data.atelierHeight;
  if (typeof height !== 'number') return;
  for (const f of document.querySelectorAll('iframe.card-frame:not(.fill)')) {
    if (f.contentWindow === e.source) f.style.height = `${Math.min(640, Math.max(20, Math.ceil(height)))}px`;
  }
});
