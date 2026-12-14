// L'étagère d'outils : liste, fiche (réglages générés depuis le script), essai, éditeur de script.
import { S, bus } from './store.js';
import { $, h, icon, fill, api, streamPost, toast, debounce, fmtMs } from './util.js';
import { buildForm } from './form.js';
import { htmlFrame } from './frame.js';
import { planBox, facts, installPackages } from './build.js';
import { interfaceTab } from './interface.js';

const rackEl = () => $('#rack');

export async function refreshTools() {
  S.tools = await api('GET', '/tools');
  renderRack();
  bus.dispatchEvent(new Event('tools'));
}

export function renderRack(force = true) {
  const tool = S.view && S.tools.find((t) => t.name === S.view);
  if (S.view && !tool) S.view = null;
  if (!force && tool) return; // pas de reconstruction d'une fiche en cours d'édition
  rackEl().replaceChildren(...(tool ? detailView(tool) : listView()));
}

export function initTools() {
  $('#panel-refresh').replaceChildren(icon('refresh', 17));
  $('#panel-refresh').addEventListener('click', () => panelDlgReload?.());
  bus.addEventListener('running', () => renderRack(false));
  bus.addEventListener('tool-ran', (e) => { if (S.view === e.detail.name) refreshPanelSoon(); });
  initEditor();
}

// ── liste ──
const toggle = (checked, onChange, label) => {
  const input = h('input', { type: 'checkbox', role: 'switch', checked, 'aria-label': label });
  input.addEventListener('change', () => onChange(input.checked, input));
  return h('span', { class: 'switch' }, input, h('i'));
};

async function setEnabled(tool, on, input) {
  try {
    Object.assign(tool, await api('POST', `/tools/${tool.name}/enabled`, { enabled: on }));
    bus.dispatchEvent(new Event('tools'));
    if (!S.view) renderRack();
  } catch (e) { input.checked = !on; toast(e.message); }
}

function listView() {
  const active = S.tools.filter((t) => t.enabled).length;
  const head = h('div', { class: 'rack-head' },
    h('h2', {}, 'Outils', S.tools.length ? h('span', { class: 'count' }, `${active} actif${active > 1 ? 's' : ''} sur ${S.tools.length}`) : null),
    h('button', { class: 'btn primary block', type: 'button', onclick: () => openEditor({}) }, icon('plus', 16), 'Ajouter un outil'));

  const units = S.tools.map((t) => {
    const state = t.error ? 'err' : S.running.has(t.name) ? 'run' : t.enabled ? 'on' : 'off';
    return h('div', { class: 'unit' },
      h('button', { class: 'unit-open', type: 'button', onclick: () => openTool(t.name) },
        h('span', { class: 'led', 'data-s': state }),
        h('span', { style: { minWidth: 0 } }, h('div', { class: 'name' }, t.title), t.error ? h('div', { class: 'bad' }, t.error) : h('div', { class: 'desc' }, t.description))),
      t.error ? h('span') : toggle(t.enabled, (on, input) => setEnabled(t, on, input), `Activer ${t.title}`));
  });

  const body = units.length
    ? h('div', { class: 'units' }, units)
    : h('div', { class: 'units' }, h('div', { class: 'rack-empty' }, h('b', {}, 'Aucun outil pour l’instant. '), 'Un outil est un script Python : le modèle peut l’appeler, et ses réglages apparaissent ici automatiquement.'));
  return [head, h('div', { class: 'rack-scroll' }, body)];
}

export function openTool(name) {
  S.view = name;
  S.tab = 'settings';
  renderRack();
  if (window.matchMedia('(max-width: 860px)').matches) $('#app').classList.add('open-rack');
}

// ── résultats (essai, actions, aperçu) ──
function resultBox(res) {
  const box = h('div', { class: `result${res.ok ? '' : ' bad'}` });
  if (!res.ok) box.append(h('pre', {}, res.error || 'Erreur inconnue.'));
  else {
    if (res.text) box.append(h('pre', {}, res.text));
    if (res.html) box.append(htmlFrame(res.html));
    if (!res.text && !res.html) box.append(h('pre', {}, '(aucun résultat)'));
  }
  const meta = h('div', { class: 'meta' }, res.ms != null ? fmtMs(res.ms) : '');
  box.append(meta);
  if (res.logs) box.append(h('pre', { style: { borderTop: '1px solid var(--line)', color: 'var(--muted)' } }, res.logs));
  if (!res.ok && res.traceback) box.append(h('details', { class: 'meta', style: { display: 'block' } }, h('summary', {}, 'Détails techniques'), h('pre', {}, res.traceback)));
  return box;
}

let panelReload = null;
const refreshPanelSoon = debounce(() => panelReload?.(), 150);

// ── fiche d'un outil ──
function detailView(tool) {
  panelReload = null;
  const head = h('div', { class: 'detail-head' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Retour à la liste des outils', onclick: () => { S.view = null; renderRack(); } }, icon('back')),
    h('h2', {}, tool.title),
    tool.error ? null : toggle(tool.enabled, (on, input) => setEnabled(tool, on, input), `Activer ${tool.title}`));
  const foot = h('div', { class: 'detail-foot' },
    h('button', { class: 'btn', type: 'button', onclick: () => openEditor({ name: tool.name }) }, 'Modifier le script'),
    h('button', { class: 'btn danger', type: 'button', onclick: () => removeTool(tool) }, icon('trash', 16), 'Supprimer'));

  if (tool.error) {
    return [h('div', { class: 'detail' }, head,
      h('div', { class: 'detail-body' }, h('div', { class: 'broken' }, tool.error), h('p', { class: 'lede', style: { margin: 0 } }, 'Corrige le script pour que l’outil réapparaisse avec ses réglages.')), foot)];
  }

  const body = h('div', { class: 'detail-body' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const onInterfaceSaved = (updated) => {
    Object.assign(tool, updated);
    bus.dispatchEvent(new Event('tools'));
  };
  const panels = {
    settings: () => settingsTab(tool),
    interface: () => interfaceTab(tool, onInterfaceSaved),
    try: () => tryTab(tool),
  };
  const show = () => {
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === S.tab));
    panelReload = null;
    body.replaceChildren(panels[S.tab]());
  };
  for (const [id, label] of [['settings', 'Réglages'], ['interface', 'Interface'], ['try', 'Essai']]) {
    tabs.append(h('button', { type: 'button', role: 'tab', 'data-tab': id, onclick: () => { S.tab = id; show(); } }, label));
  }
  show();
  return [h('div', { class: 'detail' }, head, h('p', { class: 'lede', title: tool.description }, tool.description), depsBanner(tool), tabs, body, foot)];
}

// Paquets pip manquants (bouton d'installation) et ce que le script peut faire d'après son code.
function depsBanner(tool) {
  const missing = tool.missing || [];
  const undeclared = tool.undeclared || [];
  const flags = tool.flags || [];
  if (!missing.length && !undeclared.length && !flags.length) return null;
  const box = h('div', { class: 'deps' });
  if (missing.length) {
    const err = h('div', { class: 'err', hidden: true });
    const btn = h('button', { class: 'btn primary', type: 'button' }, 'Installer les paquets');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      err.hidden = true;
      try {
        const r = await installPackages(tool);
        if (r && !r.ok) { err.textContent = r.error; err.hidden = false; }
        else if (r) toast('Paquets installés');
        await refreshTools();
      } catch (e) { err.textContent = e.message; err.hidden = false; }
      btn.disabled = false;
    });
    box.append(h('div', { class: 'warn-line' }, `Cet outil a besoin de paquets Python qui manquent : ${missing.join(', ')}.`), h('div', { class: 'btn-row' }, btn), err);
  }
  if (undeclared.length) {
    box.append(h('div', { class: 'warn-line' }, `Le script importe ${undeclared.join(', ')}, introuvable dans ce Python. Installe-le avec pip, puis déclare-le dans REQUIRES = ["…"] pour que l’appli le suive.`));
  }
  if (flags.length) box.append(h('div', { class: 'facts' }, flags.map((f) => h('span', { class: 'chip flag', title: 'Repéré dans le code du script' }, f))));
  return box;
}

function settingsTab(tool) {
  const frag = h('div');
  const vals = { ...tool.values };
  const note = h('div', { class: 'saved' });
  let panelBox = null;

  const loadPanel = async () => {
    if (!panelBox) return;
    try {
      const r = await api('GET', `/tools/${tool.name}/panel`);
      const old = panelBox.querySelector('iframe, .msg');
      const next = r.ok && r.html ? htmlFrame(r.html) : h('div', { class: 'rack-empty' }, r.ok ? '' : r.error);
      old ? old.replaceWith(next) : panelBox.append(next);
    } catch (e) { toast(e.message); }
  };

  const save = debounce(async () => {
    try {
      Object.assign(tool, await api('POST', `/tools/${tool.name}/settings`, { values: vals }));
      note.textContent = 'Enregistré';
      loadPanel();
    } catch (e) { note.textContent = e.message; }
  }, 350);

  if (tool.settings.length) {
    frag.append(buildForm(tool.settings, vals, () => { note.textContent = 'Enregistrement…'; save(); }), note);
  } else if (!tool.actions.length && !tool.has_panel) {
    frag.append(h('p', { class: 'lede', style: { margin: 0 } }, 'Cet outil n’a aucun réglage. Pour en ajouter, déclare une liste SETTINGS dans son script : le formulaire apparaîtra ici tout seul.'));
  }

  if (tool.actions.length) {
    const out = h('div');
    frag.append(h('div', { class: 'section-title' }, 'Actions'),
      h('div', { class: 'actions' }, tool.actions.map((a) => h('button', {
        class: 'btn', type: 'button',
        onclick: async (e) => {
          const btn = e.currentTarget; // après un await, e.currentTarget vaut null : on le garde avant
          if (a.confirm && !window.confirm(a.confirm)) return;
          btn.disabled = true;
          try { out.replaceChildren(resultBox(await api('POST', `/tools/${tool.name}/action`, { action: a.name }))); loadPanel(); }
          catch (err) { toast(err.message); }
          btn.disabled = false;
        },
      }, a.label))), out);
  }

  if (tool.has_panel) {
    panelBox = h('div', { class: 'live-panel' },
      h('div', { class: 'bar' }, 'Aperçu en direct',
        h('button', { class: 'icon-btn', type: 'button', title: 'Agrandir', 'aria-label': 'Agrandir l’aperçu', onclick: () => openPanelDialog(tool) }, icon('expand', 15)),
        h('button', { class: 'icon-btn', type: 'button', title: 'Actualiser', 'aria-label': 'Actualiser l’aperçu', onclick: loadPanel }, icon('refresh', 15))));
    frag.append(h('div', { class: 'section-title' }, 'Contenu'), panelBox);
    panelReload = loadPanel;
    loadPanel();
  }
  return frag;
}

// ── aperçu en grand ──
let panelDlgReload = null;

async function openPanelDialog(tool) {
  const load = async () => {
    try {
      const r = await api('GET', `/tools/${tool.name}/panel`);
      fill($('#panel-body'), r.ok && r.html ? htmlFrame(r.html, { fill: true }) : h('div', { class: 'rack-empty' }, r.ok ? 'Cet outil n’a rien à montrer.' : r.error));
    } catch (e) { toast(e.message); }
  };
  panelDlgReload = load;
  $('#panel-title').textContent = tool.title;
  await load();
  if (!$('#dlg-panel').open) $('#dlg-panel').showModal();
}

// Les arguments que le modèle remplit, d'après PARAMETERS (schéma JSON) : on peut les tester à la main.
function schemaToSpecs(params) {
  const req = new Set(params?.required || []);
  return Object.entries(params?.properties || {}).map(([key, p]) => {
    const spec = { key, label: key, help: p.description || '', required: req.has(key), default: p.default ?? '' };
    if (Array.isArray(p.enum)) {
      spec.type = 'select';
      spec.options = [...(req.has(key) ? [] : [{ value: '', label: '(non précisé)' }]), ...p.enum.map((v) => ({ value: String(v), label: String(v) }))];
      spec.default = p.default != null ? String(p.default) : spec.options[0].value;
    } else if (p.type === 'integer' || p.type === 'number') { spec.type = 'number'; spec.min = p.minimum; spec.max = p.maximum; spec.step = p.type === 'integer' ? 1 : 'any'; spec.jsType = p.type; }
    else if (p.type === 'boolean') { spec.type = 'bool'; spec.default = p.default ?? false; }
    else if (p.type === 'array' || p.type === 'object') { spec.type = 'json'; spec.json = true; }
    else spec.type = 'text';
    return spec;
  });
}

function tryTab(tool) {
  const specs = schemaToSpecs(tool.parameters);
  const vals = {};
  const out = h('div');
  const frag = h('div');
  frag.append(h('p', { class: 'lede', style: { margin: '0 0 14px' } }, specs.length
    ? 'Remplis les champs comme le ferait le modèle, puis lance l’outil pour voir ce qu’il renvoie.'
    : 'Cet outil n’attend aucun argument. Lance-le pour voir ce qu’il renvoie.'));
  if (specs.length) frag.append(buildForm(specs, vals));
  const run = h('button', { class: 'btn primary', type: 'button', style: { marginTop: '16px' } }, icon('play', 14), 'Lancer l’outil');
  run.addEventListener('click', async () => {
    const args = {};
    try {
      for (const s of specs) {
        const v = vals[s.key];
        if (s.type === 'bool') args[s.key] = !!v;
        else if (v === '' || v == null) continue;
        else if (s.json) args[s.key] = JSON.parse(v);
        else if (s.type === 'number') args[s.key] = Number(v);
        else args[s.key] = v;
      }
    } catch { toast('Un champ JSON est invalide.'); return; }
    run.disabled = true;
    try { out.replaceChildren(resultBox(await api('POST', `/tools/${tool.name}/run`, { args }))); }
    catch (e) { toast(e.message); }
    run.disabled = false;
  });
  frag.append(run, out);
  return frag;
}

async function removeTool(tool) {
  if (!window.confirm(`Supprimer l’outil « ${tool.title} » ? Son script sera effacé (ses données restent dans le dossier donnees).`)) return;
  try {
    await api('DELETE', `/tools/${tool.name}`);
    S.view = null;
    await refreshTools();
    toast('Outil supprimé');
  } catch (e) { toast(e.message); }
}

// ── éditeur de script ──
const ed = { name: null, ok: false, seq: 0, gen: null, spec: null, besoin: '', plan: null };

export async function openEditor({ name = null, source = null } = {}) {
  ed.name = name;
  const brandNew = !name && !source; // « Ajouter un outil » depuis zéro : on propose l'IA tout de suite
  const dlg = $('#dlg-editor');
  $('#editor-title').textContent = name ? `Script de « ${S.tools.find((t) => t.name === name)?.title || name} »` : 'Nouvel outil';
  $('#ai-row').hidden = !brandNew;
  $('#ai-desc').value = '';
  fill($('#ai-out'));
  $('#ai-out').hidden = true;
  ed.plan = null;
  $('#editor-hint').textContent = name ? 'Les réglages gardent leurs valeurs si leurs clés ne changent pas.' : 'Le fichier sera créé dans le dossier outils.';
  try {
    $('#code').value = source ?? (name ? (await api('GET', `/tools/${name}`)).source : await api('GET', '/template'));
  } catch (e) { toast(e.message); return; }
  buildEditorTools();
  if (!dlg.open) dlg.showModal();
  checkSource();
  if (brandNew) {
    $('#ai-desc').focus();
  } else {
    $('#code').focus();
    $('#code').setSelectionRange(0, 0);
    $('#code').scrollTop = 0;
  }
}

function buildEditorTools() {
  const file = h('input', { type: 'file', accept: '.py,text/x-python,text/plain', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    $('#code').value = await f.text();
    checkSource();
  });
  const row = $('#editor-tools');
  const helpBox = h('pre', { class: 'result', style: { display: 'none', width: '100%', maxHeight: '34vh', overflow: 'auto', padding: '12px 14px', margin: '0', font: '12.5px/1.55 var(--mono)', whiteSpace: 'pre-wrap' } });
  fill(row,
    h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, icon('upload', 16), 'Importer un fichier .py'),
    ed.name ? null : (() => {
      const toggle = h('button', { class: 'btn', type: 'button' }, icon('sparkle', 16), $('#ai-row').hidden ? 'Faire écrire par l’IA' : 'Écrire le code moi-même');
      toggle.addEventListener('click', () => {
        const r = $('#ai-row');
        r.hidden = !r.hidden;
        fill(toggle, icon('sparkle', 16), r.hidden ? 'Faire écrire par l’IA' : 'Écrire le code moi-même');
        if (!r.hidden) $('#ai-desc').focus(); else $('#code').focus();
      });
      return toggle;
    })(),
    h('button', { class: 'btn quiet', type: 'button', onclick: async () => {
      if (helpBox.style.display === 'none') {
        ed.spec ||= await api('GET', '/spec');
        helpBox.textContent = ed.spec;
        helpBox.style.display = 'block';
      } else helpBox.style.display = 'none';
    } }, 'Voir le format d’un outil'),
    file, helpBox);
}

const setStatus = (text, bad = false, ok = false) => {
  const el = $('#editor-status');
  el.className = `status${bad ? ' bad' : ''}`;
  el.replaceChildren(h('span', { class: 'led', 'data-s': bad ? 'err' : ok ? 'on' : 'off' }), text);
};

const checkSource = debounce(async () => {
  if (ed.gen) return; // pendant l'écriture par l'IA, le statut appartient à la génération
  const seq = ++ed.seq;
  try {
    const r = await api('POST', '/validate', { source: $('#code').value });
    if (seq !== ed.seq) return;
    ed.ok = r.ok;
    if (r.ok) {
      const dup = r.exists && r.name !== ed.name;
      ed.ok = !dup;
      if (dup) setStatus(`Un outil nommé « ${r.name} » existe déjà : change NAME dans le script.`, true);
      else setStatus(`Outil valide : « ${r.title} » (${r.settings} réglage${r.settings > 1 ? 's' : ''}, ${r.actions} action${r.actions > 1 ? 's' : ''}).`, false, true);
      fill($('#editor-facts'), r.requires.length || r.undeclared.length || r.flags.length ? facts(r, { toFill: [] }) : null,
        r.missing.length ? h('p', { class: 'muted small' }, 'Les paquets manquants s’installent après l’enregistrement, depuis la fiche de l’outil.') : null);
    } else { setStatus(r.error, true); fill($('#editor-facts')); }
  } catch (e) { ed.ok = false; setStatus(e.message, true); }
  $('#editor-save').disabled = !ed.ok || !!ed.gen;
}, 300);

function extractCode(buf) {
  const clean = buf.replace(/<think>[\s\S]*?(<\/think>|$)/g, '');
  const m = clean.match(/```(?:python|py)?[ \t]*\n([\s\S]*?)(```|$)/);
  return (m ? m[1] : clean).replace(/^\s+/, '');
}

// Faire écrire un outil par le modèle : il réfléchit d'abord (marche à suivre, dépendances, ce qui manque, outils déjà présents),
// puis soit signale qu'un outil existant suffit, soit écrit le script. `force` saute l'analyse déjà faite et écrit quand même.
async function generate({ force = false } = {}) {
  if (ed.gen) { ed.gen.abort(); return; }
  const besoin = force ? ed.besoin : $('#ai-desc').value.trim();
  if (!besoin) { $('#ai-desc').focus(); return; }
  if (!S.model) { toast('Choisis d’abord un modèle.'); return; }
  ed.besoin = besoin;
  const btn = $('#ai-go');
  const plan = planBox({ label: 'Analyse : marche à suivre, dépendances, ce qui manque', open: true });
  const verdict = h('div');
  const out = $('#ai-out');
  fill(out, plan.el, verdict);
  out.hidden = false;
  ed.gen = new AbortController();
  btn.textContent = 'Arrêter';
  $('#editor-save').disabled = true;
  let planBuf = force && ed.plan ? ed.plan : '';
  let codeBuf = '';
  let result = null;
  if (planBuf) plan.set(planBuf);
  setStatus(force ? `${S.model} écrit le script…` : `${S.model} analyse le besoin…`);
  try {
    await streamPost('/build', { model: S.model, besoin, plan: force && ed.plan ? ed.plan : undefined }, (ev) => {
      if (ev.type === 'build') {
        if (ev.phase === 'plan') { planBuf += ev.text; plan.set(planBuf, true); }
        else if (ev.phase === 'decision') { plan.set(planBuf, false); if (ev.decision === 'create') setStatus(`${S.model} écrit le script…`); }
        else if (ev.phase === 'code') {
          codeBuf += ev.text;
          $('#code').value = extractCode(codeBuf);
          $('#code').scrollTop = $('#code').scrollHeight;
        } else if (ev.phase === 'retry') {
          codeBuf = '';
          setStatus(`Script refusé (${ev.error}) : correction automatique ${ev.attempt}/2…`);
        }
      } else if (ev.type === 'built') result = ev.result;
      else if (ev.type === 'error') setStatus(ev.text, true);
    }, ed.gen.signal);
  } catch (e) { if (e.name !== 'AbortError') setStatus(e.message, true); }
  ed.gen = null;
  btn.textContent = 'Générer';
  plan.set(planBuf, false);
  plan.el.open = false; // l'analyse se replie : le script (ou le verdict) passe au premier plan
  if (result?.plan) ed.plan = result.plan;

  if (!result) { ed.ok = false; checkSource(); return; }
  if (!result.ok) {
    ed.ok = false;
    if (result.source) $('#code').value = result.source;
    setStatus(result.error, true);
    return;
  }
  if (result.kind === 'create') {
    $('#code').value = result.source;
    verdict.append(facts(result.proposal), h('p', { class: 'muted small' }, 'Relis le script, puis enregistre : l’outil n’est ajouté qu’à ce moment-là.'));
    checkSource();
    return;
  }
  // un outil déjà présent répond au besoin : on ne crée rien tant que tu ne le demandes pas
  const tool = S.tools.find((x) => x.name === result.tool);
  const actions = [];
  if (result.kind === 'enable' && tool) {
    actions.push(h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try { Object.assign(tool, await api('POST', `/tools/${tool.name}/enabled`, { enabled: true })); bus.dispatchEvent(new Event('tools')); renderRack(); toast(`« ${tool.title} » est activé`); b.remove(); }
      catch (err) { toast(err.message); b.disabled = false; }
    } }, `Activer « ${result.title} »`));
  }
  actions.push(
    h('button', { class: 'btn', type: 'button', onclick: () => { $('#dlg-editor').close(); openTool(result.tool); } }, `Ouvrir « ${result.title} »`),
    h('button', { class: 'btn quiet', type: 'button', onclick: () => generate({ force: true }) }, 'Créer un nouvel outil quand même'));
  verdict.append(
    h('div', { class: 'warn-line' }, result.kind === 'enable'
      ? `« ${result.title} » existe déjà mais il est désactivé : il répond à ce besoin.`
      : `« ${result.title} » est déjà dans l’appli et répond à ce besoin.`),
    h('div', { class: 'btn-row' }, actions));
  ed.ok = false;
  setStatus('Aucun script écrit : un outil existant suffit.');
}

async function saveEditor() {
  const source = $('#code').value;
  try {
    const t = ed.name ? await api('PUT', `/tools/${ed.name}`, { source }) : await api('POST', '/tools', { source });
    $('#dlg-editor').close();
    await refreshTools();
    if (!ed.name || t.missing?.length) openTool(t.name);
    else if (S.view && S.view !== t.name) S.view = t.name;
    renderRack();
    toast(t.missing?.length ? `Outil enregistré : il reste à installer ${t.missing.join(', ')} (voir sa fiche).`
      : ed.name ? 'Script enregistré' : `Outil « ${t.title} » ajouté`, t.missing?.length ? 5200 : undefined);
  } catch (e) { setStatus(e.message, true); }
}

function initEditor() {
  const code = $('#code');
  code.addEventListener('input', () => { $('#editor-save').disabled = true; checkSource(); });
  code.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b } = code;
      code.setRangeText('    ', a, b, 'end');
      code.dispatchEvent(new Event('input'));
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (ed.ok) saveEditor();
    }
  });
  $('#editor-save').addEventListener('click', saveEditor);
  $('#ai-go').addEventListener('click', () => generate());
  $('#ai-desc').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); generate(); } });
  $('#dlg-editor').addEventListener('close', () => ed.gen?.abort());
  bus.addEventListener('open-editor', (e) => openEditor({ source: e.detail.source }));
}
