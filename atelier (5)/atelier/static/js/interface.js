// Éditeur visuel de l'interface d'un outil : ses réglages et ses arguments, sans toucher au code.
// On édite des listes de champs ; « Enregistrer » envoie au serveur, qui réécrit juste SETTINGS/PARAMETERS dans le script.
import { h, icon, fill, api, toast } from './util.js';

const SETTING_TYPES = [
  ['text', 'Texte court'], ['textarea', 'Texte long'], ['password', 'Mot de passe'],
  ['number', 'Nombre'], ['range', 'Curseur'], ['bool', 'Case à cocher'], ['select', 'Liste déroulante'],
];
const PARAM_TYPES = [
  ['texte', 'Texte'], ['entier', 'Nombre entier'], ['nombre', 'Nombre décimal'],
  ['case', 'Case à cocher (oui/non)'], ['choix', 'Liste de choix'],
];

const slug = (s) => (s || '')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=[0-9])/, 'c').slice(0, 40) || 'champ';

const uniqueKey = (base, used) => {
  let k = base || 'champ', i = 2;
  while (used.has(k)) k = `${base}_${i++}`;
  return k;
};

function miniField(label, input) {
  return h('label', { class: 'mini-field' }, h('span', {}, label), input);
}

function card(children, onRemove, removeLabel) {
  return h('div', { class: 'frow' }, ...children,
    h('button', { class: 'icon-btn frow-rm', type: 'button', title: removeLabel, 'aria-label': removeLabel, onclick: onRemove }, icon('trash', 15)));
}

// ── réglages (SETTINGS) ──
function blankSetting(used) {
  return { key: uniqueKey('reglage', used), label: '', type: 'text', help: '', placeholder: '', default: '', options: [] };
}

function settingRow(s, used, onRemove, onChanged) {
  const box = h('div', { class: 'frow' });

  const draw = () => {
    const keyInput = h('input', { type: 'text', class: 'f-key mono', value: s.key, spellcheck: 'false', autocomplete: 'off' });
    const labelInput = h('input', { type: 'text', class: 'f-label', value: s.label || '', placeholder: 'ex. Ville par défaut' });
    labelInput.addEventListener('input', () => {
      s.label = labelInput.value;
      if (!s._keyTouched) {
        used.delete(s.key);
        s.key = uniqueKey(slug(s.label), used);
        used.add(s.key);
        keyInput.value = s.key;
      }
    });
    keyInput.addEventListener('focus', () => { s._keyTouched = true; });
    keyInput.addEventListener('input', () => {
      used.delete(s.key);
      s.key = slug(keyInput.value);
      if (used.has(s.key)) s.key = uniqueKey(s.key, used);
      used.add(s.key);
      if (keyInput.value !== s.key) keyInput.value = s.key;
    });

    const typeSel = h('select', { class: 'f-type' }, SETTING_TYPES.map(([v, l]) => h('option', { value: v, selected: v === s.type }, l)));
    typeSel.addEventListener('change', () => {
      s.type = typeSel.value;
      if (s.type === 'select' && !s.options.length) s.options = [{ value: 'a', label: 'Option A' }, { value: 'b', label: 'Option B' }];
      draw();
    });

    const helpInput = h('input', { type: 'text', value: s.help || '', placeholder: 'Ce que ce réglage change (optionnel)' });
    helpInput.addEventListener('input', () => { s.help = helpInput.value; });

    const rows = [h('div', { class: 'frow-top' }, labelInput, typeSel)];
    rows.push(h('div', { class: 'frow-grid' }, miniField('Clé technique', keyInput), miniField('Aide affichée', helpInput)));

    if (s.type === 'bool') {
      const chk = h('input', { type: 'checkbox', checked: !!s.default });
      chk.addEventListener('change', () => { s.default = chk.checked; });
      rows.push(h('label', { class: 'mini-field inline' }, chk, h('span', {}, 'Coché par défaut')));
    } else if (s.type === 'select') {
      const optsBox = h('div', { class: 'opt-list' });
      const defSel = h('select', {});
      const drawOpts = () => {
        fill(optsBox, s.options.map((o, i) => h('div', { class: 'opt-row' },
          h('input', { type: 'text', value: o.value, placeholder: 'valeur', oninput: (e) => { o.value = e.target.value; drawDef(); } }),
          h('input', { type: 'text', value: o.label, placeholder: 'texte affiché', oninput: (e) => { o.label = e.target.value; drawDef(); } }),
          h('button', { class: 'icon-btn', type: 'button', title: 'Supprimer cette option', 'aria-label': 'Supprimer cette option', onclick: () => { s.options.splice(i, 1); drawOpts(); drawDef(); } }, icon('trash', 14)))));
      };
      const drawDef = () => {
        fill(defSel, s.options.map((o) => h('option', { value: o.value, selected: o.value === s.default }, o.label || o.value)));
        if (!s.options.some((o) => o.value === s.default)) s.default = s.options[0]?.value || '';
      };
      defSel.addEventListener('change', () => { s.default = defSel.value; });
      drawOpts(); drawDef();
      rows.push(h('div', { class: 'mini-field' }, h('span', {}, 'Options'), optsBox,
        h('button', { class: 'btn quiet small', type: 'button', onclick: () => { s.options.push({ value: `opt${s.options.length + 1}`, label: '' }); drawOpts(); drawDef(); } }, icon('plus', 13), 'Ajouter une option')));
      rows.push(miniField('Valeur par défaut', defSel));
    } else if (s.type === 'number' || s.type === 'range') {
      const num = (val, ph) => { const i = h('input', { type: 'number', value: val ?? '', placeholder: ph }); return i; };
      const minI = num(s.min, '—'), maxI = num(s.max, '—'), stepI = num(s.step ?? 1, '1'), defI = num(s.default ?? 0, '0');
      minI.addEventListener('input', () => { s.min = minI.value === '' ? undefined : Number(minI.value); });
      maxI.addEventListener('input', () => { s.max = maxI.value === '' ? undefined : Number(maxI.value); });
      stepI.addEventListener('input', () => { s.step = stepI.value === '' ? 1 : Number(stepI.value); });
      defI.addEventListener('input', () => { s.default = defI.value === '' ? 0 : Number(defI.value); });
      rows.push(h('div', { class: 'frow-grid three' }, miniField('Minimum', minI), miniField('Maximum', maxI), miniField('Pas', stepI)));
      rows.push(miniField('Valeur par défaut', defI));
    } else {
      const defInput = s.type === 'textarea' ? h('textarea', {}, s.default || '') : h('input', { type: s.type === 'password' ? 'password' : 'text', value: s.default || '' });
      defInput.addEventListener('input', (e) => { s.default = e.target.value; });
      const placeInput = h('input', { type: 'text', value: s.placeholder || '', placeholder: 'texte indicatif dans le champ vide' });
      placeInput.addEventListener('input', () => { s.placeholder = placeInput.value; });
      rows.push(h('div', { class: 'frow-grid' }, miniField('Valeur par défaut', defInput), miniField('Texte indicatif (optionnel)', placeInput)));
    }

    fill(box, ...rows, h('button', { class: 'icon-btn frow-rm', type: 'button', title: 'Supprimer ce réglage', 'aria-label': 'Supprimer ce réglage', onclick: onRemove }, icon('trash', 15)));
    onChanged?.();
  };
  draw();
  return box;
}

// ── arguments (PARAMETERS) ──
function blankParam(used) {
  return { key: uniqueKey('argument', used), type: 'texte', description: '', required: false, enum: [] };
}

function paramRow(p, used, onRemove) {
  const box = h('div', { class: 'frow' });
  const draw = () => {
    const keyInput = h('input', { type: 'text', class: 'f-key mono', value: p.key, spellcheck: 'false', autocomplete: 'off' });
    keyInput.addEventListener('focus', () => { p._keyTouched = true; });
    keyInput.addEventListener('input', () => {
      used.delete(p.key);
      p.key = slug(keyInput.value);
      if (used.has(p.key)) p.key = uniqueKey(p.key, used);
      used.add(p.key);
      if (keyInput.value !== p.key) keyInput.value = p.key;
    });
    const descInput = h('input', { type: 'text', value: p.description || '', placeholder: 'Ce que le modèle doit y mettre (ex. nom de la ville)' });
    descInput.addEventListener('input', () => {
      p.description = descInput.value;
      if (!p._keyTouched && p.description) {
        used.delete(p.key);
        p.key = uniqueKey(slug(p.description.split(' ').slice(0, 3).join(' ')), used);
        used.add(p.key);
        keyInput.value = p.key;
      }
    });
    const typeSel = h('select', { class: 'f-type' }, PARAM_TYPES.map(([v, l]) => h('option', { value: v, selected: v === p.type }, l)));
    typeSel.addEventListener('change', () => { p.type = typeSel.value; draw(); });
    const reqChk = h('input', { type: 'checkbox', checked: !!p.required });
    reqChk.addEventListener('change', () => { p.required = reqChk.checked; });

    const rows = [h('div', { class: 'frow-top' }, descInput, typeSel)];
    rows.push(h('div', { class: 'frow-grid' }, miniField('Clé technique', keyInput),
      h('label', { class: 'mini-field inline', style: { alignSelf: 'end' } }, reqChk, h('span', {}, 'Le modèle doit le préciser'))));

    if (p.type === 'choix') {
      const optsBox = h('div', { class: 'opt-list' });
      const drawOpts = () => fill(optsBox, p.enum.map((v, i) => h('div', { class: 'opt-row' },
        h('input', { type: 'text', value: v, placeholder: 'valeur possible', oninput: (e) => { p.enum[i] = e.target.value; } }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Supprimer cette valeur', 'aria-label': 'Supprimer cette valeur', onclick: () => { p.enum.splice(i, 1); drawOpts(); } }))));
      drawOpts();
      rows.push(h('div', { class: 'mini-field' }, h('span', {}, 'Valeurs possibles'), optsBox,
        h('button', { class: 'btn quiet small', type: 'button', onclick: () => { p.enum.push(''); drawOpts(); } }, icon('plus', 13), 'Ajouter une valeur')));
    }
    fill(box, ...rows, h('button', { class: 'icon-btn frow-rm', type: 'button', title: 'Supprimer cet argument', 'aria-label': 'Supprimer cet argument', onclick: onRemove }, icon('trash', 15)));
  };
  draw();
  return box;
}

/** onSaved(toolPublic) est appelé après un enregistrement réussi, pour que l'appelant resynchronise l'outil affiché. */
export function interfaceTab(tool, onSaved) {
  const wrap = h('div');
  fill(wrap, h('p', { class: 'lede', style: { margin: '0 0 16px' } }, 'Chargement…'));

  (async () => {
    let data;
    try { data = await api('GET', `/tools/${tool.name}/interface`); }
    catch (e) { fill(wrap, h('p', { class: 'lede' }, e.message)); return; }

    const settings = (data.settings || []).map((s) => ({ ...s, options: (s.options || []).map((o) => ({ ...o })) }));
    const parameters = (data.parameters || []).map((p) => ({ ...p, enum: [...(p.enum || [])] }));
    const usedS = new Set(settings.map((s) => s.key));
    const usedP = new Set(parameters.map((p) => p.key));

    const settingsList = h('div', { class: 'flist' });
    const paramsList = h('div', { class: 'flist' });
    const err = h('div', { class: 'err', hidden: true });
    const saveBtn = h('button', { class: 'btn primary', type: 'button' }, 'Enregistrer l’interface');

    const renderSettings = () => fill(settingsList, settings.length ? settings.map((s, i) =>
      settingRow(s, usedS, () => { usedS.delete(s.key); settings.splice(i, 1); renderSettings(); })) :
      h('p', { class: 'lede small', style: { margin: '2px 0 0' } }, 'Aucun réglage pour l’instant.'));
    const renderParams = () => fill(paramsList, parameters.length ? parameters.map((p, i) =>
      paramRow(p, usedP, () => { usedP.delete(p.key); parameters.splice(i, 1); renderParams(); })) :
      h('p', { class: 'lede small', style: { margin: '2px 0 0' } }, 'Aucun argument pour l’instant.'));
    renderSettings();
    renderParams();

    saveBtn.addEventListener('click', async () => {
      err.hidden = true;
      saveBtn.disabled = true;
      try {
        const updated = await api('PUT', `/tools/${tool.name}/interface`, {
          settings: settings.map(({ _keyTouched, ...s }) => s),
          parameters: parameters.map(({ _keyTouched, ...p }) => p),
        });
        toast('Interface enregistrée');
        onSaved?.(updated);
      } catch (e) { err.textContent = e.message; err.hidden = false; }
      saveBtn.disabled = false;
    });

    fill(wrap,
      h('p', { class: 'lede', style: { margin: '0 0 16px' } },
        'Ajoute, renomme ou supprime les champs de l’outil. Un champ ajouté ici doit ensuite être lu par le script ' +
        '(demande à l’IA de le faire dans « Modifier le script », ou écris-le toi-même) pour avoir un effet.'),
      h('div', { class: 'section-title', style: { marginTop: 0 } }, 'Réglages', h('span', { class: 'muted small' }, ' — ce que tu configures dans l’onglet Réglages')),
      settingsList,
      h('button', { class: 'btn', type: 'button', onclick: () => { const s = blankSetting(usedS); usedS.add(s.key); settings.push(s); renderSettings(); } }, icon('plus', 15), 'Ajouter un réglage'),
      h('div', { class: 'section-title' }, 'Arguments', h('span', { class: 'muted small' }, ' — ce que le modèle remplit quand il appelle l’outil')),
      paramsList,
      h('button', { class: 'btn', type: 'button', onclick: () => { const p = blankParam(usedP); usedP.add(p.key); parameters.push(p); renderParams(); } }, icon('plus', 15), 'Ajouter un argument'),
      err, h('div', { class: 'btn-row' }, saveBtn));
  })();

  return wrap;
}
