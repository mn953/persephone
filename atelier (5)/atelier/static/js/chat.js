// La conversation : liste des messages, flux en direct, bons de passage des outils.
import { S, bus, currentConvo, saveConvos } from './store.js';
import { $, h, icon, fill, streamChat, toast, fmtMs, uid } from './util.js';
import { renderMarkdown, splitReasoning } from './markdown.js';
import { htmlFrame } from './frame.js';
import { buildView } from './creation.js';

const log = () => $('#log');
const column = () => $('#column');
const views = new WeakMap(); // tour de parole → vue (pour mettre à jour sans tout reconstruire)
let stick = true;
let raf = 0;

const visibleText = (turn) => turn.parts.filter((p) => p.type === 'text').map((p) => splitReasoning(p.text).visible).filter(Boolean).join('\n\n');

// ── vues des parties d'un message ──
function thinkBlock() {
  const body = h('div', { class: 'body' });
  const el = h('details', { class: 'think' }, h('summary', {}, icon('chevron', 14), 'Réflexion'), body);
  el.querySelector('summary .ico').classList.add('chev');
  return {
    el,
    set(text, live) {
      el.hidden = !text;
      body.textContent = text;
      el.classList.toggle('live', live);
      if (live && body.scrollHeight > body.clientHeight) body.scrollTop = body.scrollHeight;
    },
  };
}

function textView() {
  const think = thinkBlock();
  const prose = h('div', { class: 'prose' });
  const el = h('div', {}, think.el, prose);
  let last = null;
  return {
    el,
    update(part, live) {
      const key = `${part.text}|${live}`;
      if (key === last) return;
      last = key;
      const { thinking, visible, open } = splitReasoning(part.text);
      think.set(thinking, live && open);
      prose.hidden = !visible;
      if (visible) renderMarkdown(prose, visible);
    },
  };
}

function thinkingView() {
  const t = thinkBlock();
  return { el: t.el, update: (part, live) => t.set(part.text.trim(), live) };
}

const argsSummary = (args) => {
  const e = Object.entries(args || {});
  return e.length ? e.map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ') : 'sans argument';
};

function toolView() {
  const led = h('span', { class: 'led' });
  const title = h('span', { class: 'slip-title' });
  const args = h('span', { class: 'slip-args' });
  const ms = h('span', { class: 'slip-ms' });
  const chev = icon('chevron', 14);
  chev.classList.add('chev');
  const el = h('div', { class: 'slip' });
  const head = h('button', { class: 'slip-head', type: 'button', 'aria-expanded': 'false', onclick: () => { const o = el.classList.toggle('open'); head.setAttribute('aria-expanded', o); } }, led, title, args, ms, chev);
  const body = h('div', { class: 'slip-body' });
  el.append(head, body);
  let sig = '';
  let frame = null;
  let frameHtml = null;
  return {
    el,
    update(p) {
      led.dataset.s = p.state === 'running' ? 'run' : p.state === 'ok' ? 'on' : 'err';
      title.textContent = p.title || p.name;
      args.textContent = argsSummary(p.args);
      ms.textContent = p.state === 'running' ? 'en cours' : p.ms != null ? fmtMs(p.ms) : '';
      const s = `${p.state}|${p.text?.length}|${p.logs?.length}`;
      if (s !== sig) {
        sig = s;
        fill(body,
          h('h5', {}, 'Arguments'), h('pre', {}, JSON.stringify(p.args || {}, null, 2)),
          p.state === 'running' ? null : [h('h5', {}, p.state === 'ok' ? 'Ce que le modèle a reçu' : 'Erreur'), h('pre', {}, p.text || '')],
          p.logs ? [h('h5', {}, 'Journal'), h('pre', {}, p.logs)] : null,
        );
      }
      if (p.html !== frameHtml) {
        frame?.remove();
        frame = p.html ? htmlFrame(p.html) : null;
        frameHtml = p.html;
        if (frame) el.append(frame);
      }
    },
  };
}

const simpleView = (cls) => {
  const el = h('div', { class: cls });
  return { el, update: (p) => { el.textContent = p.text; } };
};

// ce que la carte de création d'outil peut demander à la conversation
const creationCtx = {
  resume: (text) => send(text),
  sync: () => syncAll(),
  busy: () => S.streaming,
};

function syncAll() {
  for (const t of currentConvo()?.turns || []) views.get(t)?.sync?.();
}

function partView(part) {
  switch (part.type) {
    case 'thinking': return thinkingView();
    case 'text': return textView();
    case 'tool': return part.name === 'creer_outil' ? buildView(creationCtx) : toolView();
    case 'notice': return simpleView('note');
    default: return simpleView('err');
  }
}

function syncParts(container, turn) {
  turn.parts.forEach((part, i) => {
    let v = views.get(part);
    if (!v) { v = partView(part); views.set(part, v); }
    if (container.children[i] !== v.el) container.insertBefore(v.el, container.children[i] || null);
    v.update(part, turn === S.liveTurn && i === turn.parts.length - 1);
  });
}

function syncFoot(foot, turn, convo) {
  foot.replaceChildren();
  if (turn === S.liveTurn) return;
  const copy = h('button', { class: 'icon-btn', type: 'button', title: 'Copier la réponse', 'aria-label': 'Copier la réponse' }, icon('copy', 16));
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(visibleText(turn)); toast('Réponse copiée'); } catch { toast('Copie impossible'); }
  });
  foot.append(copy);
  if (turn === convo.turns.at(-1)) {
    foot.append(h('button', { class: 'icon-btn', type: 'button', title: 'Régénérer', 'aria-label': 'Régénérer la réponse', onclick: regenerate }, icon('refresh', 16)));
  }
  const st = turn.stats;
  if (st && st.eval_count && st.eval_duration) {
    const tps = st.eval_count / (st.eval_duration / 1e9);
    foot.append(h('span', { class: 'stat' }, `${turn.model}, ${tps.toFixed(1).replace('.', ',')} tokens/s`));
  } else if (turn.model) {
    foot.append(h('span', { class: 'stat' }, turn.model));
  }
}

function assistantView(turn, convo) {
  const parts = h('div');
  const foot = h('div', { class: 'msg-foot' });
  const el = h('article', { class: 'msg assistant' }, parts, foot);
  const view = { el, sync: () => { syncParts(parts, turn); syncFoot(foot, turn, convo); } };
  views.set(turn, view);
  return view;
}

// ── accueil / états vides ──
function hello() {
  const tools = S.tools.filter((t) => t.enabled && !t.error);
  const hour = new Date().getHours();
  const el = h('section', { class: 'hello' });

  if (!S.ollama.ok) {
    el.append(
      h('h1', {}, "Ollama ne répond pas."),
      h('div', { class: 'callout' },
        h('h2', {}, 'Atelier ne trouve pas Ollama'),
        h('p', {}, S.ollama.error || 'Connexion impossible.'),
        h('p', {}, 'Vérifie qu’Ollama est lancé (commande ', h('code', {}, 'ollama serve'), ') ou corrige son adresse dans les réglages.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => bus.dispatchEvent(new Event('reload-state')) }, 'Réessayer'),
          h('button', { class: 'btn', type: 'button', onclick: () => bus.dispatchEvent(new Event('open-settings')) }, 'Ouvrir les réglages'))));
    return el;
  }
  if (!S.ollama.models.length) {
    el.append(
      h('h1', {}, 'Aucun modèle installé.'),
      h('div', { class: 'callout' },
        h('h2', {}, 'Télécharge un premier modèle'),
        h('p', {}, 'Dans un terminal : ', h('code', {}, 'ollama pull qwen2.5:7b'), ' puis reviens ici.'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => bus.dispatchEvent(new Event('reload-state')) }, 'Actualiser')));
    return el;
  }

  el.append(h('h1', {}, hour >= 18 || hour < 4 ? 'Bonsoir.' : 'Bonjour.'));
  const n = tools.length;
  el.append(h('p', { class: 'lede' }, n
    ? `${S.model} tourne en local, avec ${n} outil${n > 1 ? 's' : ''} branché${n > 1 ? 's' : ''}. Il les appelle seul quand c’est utile${S.config.creation_outils ? ', et te propose d’en écrire un nouveau s’il en manque un' : ''}.`
    : `${S.model} tourne en local. Aucun outil n’est branché : ajoute-en un dans la colonne de droite${S.config.creation_outils ? ', ou demande ce que tu veux : s’il lui manque un outil, il te propose de l’écrire' : ''}.`));

  const tries = tools.filter((t) => t.example);
  if (tries.length) {
    el.append(h('ul', { class: 'tries' }, tries.map((t) =>
      h('li', {}, h('button', { type: 'button', onclick: () => send(t.example) }, h('span', { class: 'q' }, t.example), h('span', { class: 'from' }, t.title))))));
  }
  return el;
}

// ── affichage ──
export function renderLog() {
  const c = currentConvo();
  const col = column();
  if (!c || !c.turns.length) { col.replaceChildren(hello()); return; }
  col.replaceChildren(...c.turns.map((t) => {
    if (t.role === 'user') return h('article', { class: 'msg user' }, h('div', { class: 'bubble' }, t.content));
    const v = assistantView(t, c);
    v.sync();
    return v.el;
  }));
  scrollDown(true);
}

function scrollDown(force = false) {
  if (force || stick) log().scrollTop = log().scrollHeight;
}

function schedule(turn) {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    views.get(turn)?.sync();
    scrollDown();
  });
}

// ── envoi ──
export function renderComposer() {
  const btn = $('#send');
  const ta = $('#prompt');
  btn.replaceChildren(icon(S.streaming ? 'stop' : 'send', 20));
  btn.classList.toggle('stop', S.streaming);
  btn.setAttribute('aria-label', S.streaming ? 'Arrêter' : 'Envoyer');
  btn.disabled = !S.streaming && (!S.model || !ta.value.trim());
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(220, ta.scrollHeight)}px`;
}

export function initChat() {
  const ta = $('#prompt');
  log().addEventListener('scroll', () => { stick = log().scrollHeight - log().scrollTop - log().clientHeight < 140; });
  ta.addEventListener('input', renderComposer);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#composer').requestSubmit(); }
  });
  $('#composer').addEventListener('submit', (e) => {
    e.preventDefault();
    if (S.streaming) { S.abort?.abort(); return; }
    const text = ta.value.trim();
    if (!text) return;
    ta.value = '';
    renderComposer();
    send(text);
  });
  bus.addEventListener('tools', () => { if (!currentConvo()?.turns.length) renderLog(); else if (!S.streaming) syncAll(); });
  renderComposer();
}

export function newChat() {
  if (S.streaming) return;
  S.current = null;
  renderLog();
  renderConvos();
  $('#prompt').focus();
}

export function openConvo(id) {
  if (S.streaming) { toast('Attends la fin de la réponse ou arrête-la.'); return; }
  S.current = id;
  renderLog();
  renderConvos();
}

export function deleteConvo(id) {
  if (S.streaming) return;
  S.convos = S.convos.filter((c) => c.id !== id);
  if (S.current === id) S.current = null;
  saveConvos();
  renderLog();
  renderConvos();
}

export function renderConvos() {
  const nav = $('#convos');
  if (!S.convos.length) { nav.replaceChildren(h('div', { class: 'empty-side' }, 'Tes conversations apparaîtront ici.')); return; }
  nav.replaceChildren(...S.convos.map((c) => {
    const row = h('div', { class: 'convo', role: 'button', tabindex: '0', 'aria-current': String(c.id === S.current), onclick: () => openConvo(c.id) },
      h('span', { class: 't' }, c.title || 'Sans titre'),
      h('button', { class: 'x', type: 'button', title: 'Supprimer', 'aria-label': `Supprimer « ${c.title} »`, onclick: (e) => { e.stopPropagation(); deleteConvo(c.id); } }, icon('close', 14)));
    row.addEventListener('keydown', (e) => { if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openConvo(c.id); } });
    return row;
  }));
}

export function send(text) {
  if (S.streaming) return;
  if (!S.model) { toast('Choisis d’abord un modèle.'); return; }
  let c = currentConvo();
  if (!c) {
    c = { id: uid(), title: text.slice(0, 48), updated: Date.now(), turns: [] };
    S.convos.unshift(c);
    S.current = c.id;
  }
  c.turns.push({ role: 'user', content: text });
  startTurn(c);
}

export function regenerate() {
  const c = currentConvo();
  if (!c || S.streaming || c.turns.at(-1)?.role !== 'assistant') return;
  c.turns.pop();
  startTurn(c);
}

function history(c) {
  const msgs = [];
  for (const t of c.turns) {
    if (t === S.liveTurn) break;
    if (t.role === 'user') msgs.push({ role: 'user', content: t.content });
    else msgs.push(...(t.raw || []));
  }
  return msgs;
}

function appendTo(turn, type, text) {
  const last = turn.parts.at(-1);
  if (last && last.type === type) last.text += text;
  else turn.parts.push({ type, text });
}

function onEvent(turn, ev) {
  switch (ev.type) {
    case 'token': appendTo(turn, 'text', ev.text); turn.roundText += ev.text; break;
    case 'thinking': appendTo(turn, 'thinking', ev.text); break;
    case 'notice': turn.parts.push({ type: 'notice', text: ev.text }); break;
    case 'build': {
      const p = turn.parts.find((x) => x.type === 'tool' && x.id === ev.id);
      if (!p) break;
      const b = (p.build ||= { phase: 'plan', plan: '', code: '', attempt: 0 });
      if (ev.phase === 'plan') { b.phase = 'plan'; b.plan += ev.text; }
      else if (ev.phase === 'code') { if (b.phase !== 'code') { b.code = ''; b.phase = 'code'; } b.code += ev.text; }
      else if (ev.phase === 'retry') { b.phase = 'retry'; b.attempt = ev.attempt; b.code = ''; }
      else if (ev.phase === 'decision') b.decision = ev.decision;
      break;
    }
    case 'tool_start':
      turn.parts.push({ type: 'tool', id: ev.id, name: ev.name, title: ev.title, args: ev.args, state: 'running' });
      S.running.add(ev.name);
      bus.dispatchEvent(new Event('running'));
      break;
    case 'tool_end': {
      const p = turn.parts.find((x) => x.type === 'tool' && x.id === ev.id);
      if (p) Object.assign(p, { state: ev.ok ? 'ok' : 'error', text: ev.text, html: ev.html, ms: ev.ms, logs: ev.logs });
      if (p && p.name === 'creer_outil') {
        p.build ||= { phase: 'plan', plan: '', code: '', attempt: 0 };
        p.build.code = '';
        if (ev.proposal) {
          if (!p.build.plan) p.build.plan = ev.proposal.plan || '';
          delete ev.proposal.plan; // déjà gardé dans p.build.plan
          p.proposal = ev.proposal;
          if (ev.proposal.kind === 'create') p.decision = 'pending';
        }
      }
      S.running.delete(p?.name);
      bus.dispatchEvent(new Event('running'));
      bus.dispatchEvent(new CustomEvent('tool-ran', { detail: { name: p?.name } }));
      break;
    }
    case 'append': turn.raw.push(ev.message); turn.roundText = ''; break;
    case 'done': turn.stats = ev.stats; break;
    case 'error': turn.parts.push({ type: 'error', text: ev.text }); break;
    default: break;
  }
  schedule(turn);
}

async function startTurn(c) {
  const turn = { role: 'assistant', parts: [], raw: [], roundText: '', model: S.model, stats: null };
  const msgs = history(c);
  c.turns.push(turn);
  c.updated = Date.now();
  c.model = S.model;
  S.convos.sort((a, b) => b.updated - a.updated);
  S.liveTurn = turn;
  S.streaming = true;
  S.abort = new AbortController();
  stick = true;
  renderLog();
  renderConvos();
  renderComposer();

  try {
    await streamChat({ model: S.model, messages: msgs }, (ev) => onEvent(turn, ev), S.abort.signal);
  } catch (e) {
    if (e.name !== 'AbortError') turn.parts.push({ type: 'error', text: e.message || String(e) });
  } finally {
    // garde ce qui a déjà été écrit pour que le modèle s'en souvienne
    const partial = splitReasoning(turn.roundText).visible;
    if (partial) turn.raw.push({ role: 'assistant', content: partial });
    for (const p of turn.parts) if (p.type === 'tool' && p.state === 'running') { p.state = 'error'; p.text = 'Interrompu.'; }
    S.running.clear();
    bus.dispatchEvent(new Event('running'));
    S.streaming = false;
    S.liveTurn = null;
    S.abort = null;
    saveConvos();
    views.get(turn)?.sync();
    renderComposer();
    $('#prompt').focus();
  }
}
