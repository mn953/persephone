// La carte « Création d'un outil » dans la conversation : analyse en direct, puis proposition à accepter.
// Le modèle ne fait que proposer : rien n'est installé tant que l'utilisateur n'a pas cliqué sur « Installer ».
import { S, bus, saveConvos } from './store.js';
import { h, icon, fill, api, toast, fmtMs } from './util.js';
import { planBox, facts, installPackages } from './build.js';
import { refreshTools, openTool } from './tools.js';

const toolOf = (name) => S.tools.find((t) => t.name === name);
const emptyFields = (tool, prop) => (prop.to_fill || []).filter((f) => !String(tool?.values?.[f.key] ?? '').trim());

const phaseLabel = (b) => {
  if (b.phase === 'code') return b.attempt ? `correction automatique ${b.attempt}/2…` : 'écriture du script…';
  if (b.phase === 'retry') return `correction automatique ${b.attempt}/2…`;
  return 'analyse du besoin…';
};

function scriptDetails(src) {
  const chev = icon('chevron', 14);
  chev.classList.add('chev');
  const lines = src.split('\n').length - 1;
  return h('details', { class: 'plan' }, h('summary', {}, chev, `Voir le script (${lines} lignes)`), h('pre', { class: 'src' }, src));
}

/** ctx = { resume(texte) : relance la conversation, sync() : redessine, busy() : une réponse est en cours } */
export function buildView(ctx) {
  const led = h('span', { class: 'led' });
  const state = h('span', { class: 'build-state' });
  const ms = h('span', { class: 'slip-ms' });
  const head = h('div', { class: 'build-head' }, led, h('span', { class: 'slip-title' }, 'Création d’un outil'), state, ms);
  const need = h('p', { class: 'build-need' });
  const plan = planBox({ label: 'Analyse : marche à suivre, dépendances, ce qui manque' });
  const codePre = h('pre', { class: 'src live' });
  const codeBox = h('div', { class: 'build-code' }, h('div', { class: 'cap' }, 'Script en cours d’écriture'), codePre);
  const out = h('div');
  const el = h('div', { class: 'build' }, head, need, plan.el, codeBox, out);

  let opened = false;
  let wasRunning = false;
  let sig = '';

  function proposalView(p) {
    const prop = p.proposal;
    const box = h('div', { class: 'proposal' });
    const busy = ctx.busy() || p.installing;

    if (prop.kind === 'reuse') {
      box.append(h('p', { class: 'line' }, 'Un outil déjà présent suffit : ', h('b', {}, prop.title), '. Pas besoin d’en créer un.'));
      return box;
    }

    if (prop.kind === 'enable') {
      if (p.decision === 'activated') {
        box.append(h('p', { class: 'line' }, 'Outil activé : ', h('b', {}, prop.title), '.'));
        return box;
      }
      box.append(
        h('p', { class: 'line' }, h('b', {}, prop.title), ' existe déjà dans l’appli mais il est désactivé : il répond à ce besoin.'),
        h('div', { class: 'btn-row' }, h('button', {
          class: 'btn primary', type: 'button', disabled: busy,
          onclick: async () => {
            try {
              await api('POST', `/tools/${prop.tool}/enabled`, { enabled: true });
              p.decision = 'activated';
              p.resumed = true;
              await refreshTools();
              saveConvos();
              ctx.sync();
              ctx.resume(`J’ai activé l’outil « ${prop.title} ». Reprends ma demande précédente en l’utilisant.`);
            } catch (e) { toast(e.message); }
          },
        }, 'Activer et reprendre ma demande')));
      return box;
    }

    // ── nouvel outil ──
    box.append(
      h('div', { class: 'proposal-title' }, h('b', {}, prop.title), h('code', {}, `${prop.name}.py`)),
      h('p', { class: 'desc' }, prop.description));

    if (p.decision === 'refused') {
      box.append(h('p', { class: 'line muted' }, 'Proposition refusée : rien n’a été installé.'), scriptDetails(prop.source));
      return box;
    }

    if (p.decision === 'installed') {
      const tool = toolOf(p.installedName);
      if (!tool) { box.append(h('p', { class: 'line muted' }, 'Cet outil a été installé, puis supprimé depuis.')); return box; }
      const empty = emptyFields(tool, prop);
      const missing = tool.missing || [];
      const ready = !missing.length && !empty.length;
      const rows = [h('li', { class: 'done' }, `Installé et activé : « ${tool.title} »`)];
      if (missing.length) rows.push(h('li', { class: 'todo' }, `Paquets à installer : ${missing.join(', ')}`));
      if (empty.length) rows.push(h('li', { class: 'todo' }, `À renseigner dans ses réglages : ${empty.map((f) => f.label).join(', ')}`));
      box.append(h('ul', { class: 'checklist' }, rows));
      if (p.err) box.append(h('div', { class: 'err' }, p.err));
      const btns = [];
      if (missing.length) {
        btns.push(h('button', {
          class: 'btn primary', type: 'button', disabled: busy,
          onclick: async () => {
            p.installing = true; p.err = ''; ctx.sync();
            try {
              const r = await installPackages(tool);
              if (r && !r.ok) p.err = r.error;
              else if (r) toast('Paquets installés');
            } catch (e) { p.err = e.message; }
            p.installing = false;
            await refreshTools();
            saveConvos();
            ctx.sync();
          },
        }, p.installing ? 'Installation…' : 'Installer les paquets'));
      }
      if (empty.length) btns.push(h('button', { class: 'btn', type: 'button', onclick: () => openTool(tool.name) }, 'Régler l’outil'));
      if (!p.resumed) {
        btns.push(h('button', {
          class: ready && !missing.length ? 'btn primary' : 'btn', type: 'button', disabled: busy || !ready,
          title: ready ? '' : 'Termine d’abord les étapes ci-dessus.',
          onclick: () => { p.resumed = true; saveConvos(); ctx.sync(); ctx.resume(resumeText(tool)); },
        }, 'Reprendre ma demande'));
      }
      if (btns.length) box.append(h('div', { class: 'btn-row' }, btns));
      return box;
    }

    // en attente de décision
    box.append(
      h('div', { class: 'warn-line' }, 'Ce script, écrit par le modèle, s’exécutera sur ton ordinateur avec tes droits. Lis-le avant de l’installer.'),
      facts(prop),
      scriptDetails(prop.source),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn primary', type: 'button', disabled: busy, onclick: (e) => install(p, e.currentTarget) }, icon('check', 15), 'Installer l’outil'),
        h('button', { class: 'btn', type: 'button', onclick: () => bus.dispatchEvent(new CustomEvent('open-editor', { detail: { source: prop.source } })) }, 'Ouvrir dans l’éditeur'),
        h('button', { class: 'btn quiet', type: 'button', disabled: busy, onclick: () => { p.decision = 'refused'; saveConvos(); ctx.sync(); } }, 'Refuser')));
    if (p.err) box.append(h('div', { class: 'err' }, p.err));
    return box;
  }

  const resumeText = (tool) => `L’outil « ${tool.title} » est installé et activé. Reprends ma demande précédente en l’utilisant.`;

  async function install(p, btn) {
    btn.disabled = true;
    p.err = '';
    try {
      const tool = await api('POST', '/tools', { source: p.proposal.source });
      await api('POST', `/tools/${tool.name}/enabled`, { enabled: true });
      p.decision = 'installed';
      p.installedName = tool.name;
      await refreshTools();
      saveConvos();
      const now = toolOf(tool.name);
      if (now && !(now.missing || []).length && !emptyFields(now, p.proposal).length) {
        p.resumed = true; // rien d'autre à faire : la demande reprend toute seule
        saveConvos();
        ctx.sync();
        ctx.resume(resumeText(now));
      } else ctx.sync();
    } catch (e) {
      p.err = e.message;
      btn.disabled = false;
      ctx.sync();
    }
  }

  return {
    el,
    update(p) {
      const b = p.build || {};
      const running = p.state === 'running';
      led.dataset.s = running ? 'run' : p.state === 'ok' ? 'on' : 'err';
      need.textContent = p.args?.besoin ? `Besoin : ${p.args.besoin}` : '';
      need.hidden = !need.textContent;
      ms.textContent = running ? '' : p.ms != null ? fmtMs(p.ms) : '';
      const kind = p.proposal?.kind;
      state.textContent = running ? phaseLabel(b)
        : p.state !== 'ok' ? 'échec'
        : kind === 'reuse' ? 'un outil existant suffit'
        : kind === 'enable' ? (p.decision === 'activated' ? 'outil activé' : 'un outil existant à activer')
        : p.decision === 'installed' ? 'installé' : p.decision === 'refused' ? 'refusé' : 'à valider';

      plan.set(b.plan, running && b.phase === 'plan');
      if (running && b.plan && !opened) { plan.el.open = true; opened = true; } // l'analyse se déroule sous tes yeux…
      if (wasRunning && !running) plan.el.open = false;                         // …puis se replie pour laisser voir la proposition
      wasRunning = running;

      codeBox.hidden = !(running && (b.phase === 'code' || b.phase === 'retry') && b.code);
      if (!codeBox.hidden) { codePre.textContent = b.code; codePre.scrollTop = codePre.scrollHeight; }

      const tool = toolOf(p.installedName);
      const s = JSON.stringify([p.state, p.decision, p.resumed, p.installing, p.err, kind, ctx.busy(), tool?.missing, tool?.values, tool?.title]);
      if (s === sig) return;
      sig = s;
      if (p.state === 'error' && !p.proposal) fill(out, h('div', { class: 'err' }, p.text || 'La création a échoué.'));
      else if (p.proposal) fill(out, proposalView(p));
      else fill(out);
    },
  };
}
