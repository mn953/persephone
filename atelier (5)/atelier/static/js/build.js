// Briques partagées par l'éditeur et le chat quand le modèle conçoit un outil :
// l'analyse (marche à suivre, dépendances, manques), les pastilles de dépendances, l'installation de paquets.
import { h, icon, api } from './util.js';
import { renderMarkdown, splitReasoning } from './markdown.js';

/** Zone repliable qui montre la réflexion du modèle avant d'écrire le script. */
export function planBox({ label = 'Analyse du besoin', open = false } = {}) {
  const chev = icon('chevron', 14);
  chev.classList.add('chev');
  const prose = h('div', { class: 'prose' });
  const el = h('details', { class: 'plan', open }, h('summary', {}, chev, label), prose);
  let last = null;
  return {
    el,
    set(text, live = false) {
      const { visible } = splitReasoning(text || '');
      el.hidden = !visible;
      el.classList.toggle('live', live);
      if (visible === last) return;
      last = visible;
      if (visible) renderMarkdown(prose, visible);
    },
  };
}

/** Ce qu'il faut savoir avant d'accepter un script : paquets, réglages à remplir, ce qu'il peut faire.
 *  Accepte une proposition (to_fill) ou un outil installé (requires, missing, undeclared, flags). */
export function facts(p, { toFill = p.to_fill || [] } = {}) {
  const chips = [];
  const chip = (cls, text, title) => chips.push(h('span', { class: `chip ${cls}`, title: title || null }, text));
  const missing = new Set(p.missing || []);
  for (const r of p.requires || []) {
    chip(missing.has(r) ? 'warn' : 'ok', missing.has(r) ? `${r} : paquet à installer` : `${r} : installé`, 'Paquet pip');
  }
  for (const u of p.undeclared || []) chip('warn', `${u} : importé mais introuvable`, 'Le script importe ce module, absent de ce Python et non déclaré dans REQUIRES.');
  for (const f of toFill) chip('todo', `à renseigner : ${f.label}`, 'Réglage vide à remplir après l’installation');
  for (const f of p.flags || []) chip('flag', f, 'Ce que le script peut faire, repéré dans son code : relis-le avant de l’accepter.');
  if (!chips.length) chip('ok', 'aucune dépendance, rien à renseigner');
  return h('div', { class: 'facts' }, chips);
}

/** Installe avec pip les paquets manquants d'un outil (après confirmation). Renvoie la réponse du serveur, ou null si annulé. */
export async function installPackages(tool) {
  const list = (tool.missing || []).join(', ');
  const ok = window.confirm(
    `Installer avec pip : ${list} ?\n\nCes paquets sont téléchargés sur internet (PyPI) et s’installent dans le Python qui fait tourner Atelier. `
    + 'Vérifie que les noms sont ceux de bibliothèques que tu connais.');
  if (!ok) return null;
  return api('POST', `/tools/${tool.name}/install`);
}
