// Générateur de formulaires : c'est lui qui fait changer l'interface selon ce que déclare chaque script.
import { h } from './util.js';

let n = 0;

/** specs = [{key,label,type,default,options,min,max,step,help,placeholder,required,show_if}] ; vals est modifié en place. */
export function buildForm(specs, vals, onChange) {
  const form = h('div', { class: 'form' });
  const rows = [];
  const refresh = () => {
    for (const r of rows) {
      const c = r.spec.show_if;
      r.el.hidden = c ? String(vals[c.key]) !== String(c.value) : false;
    }
  };
  for (const spec of specs) {
    if (!(spec.key in vals)) vals[spec.key] = spec.default;
    const el = field(spec, vals, () => { refresh(); onChange?.(spec.key, vals[spec.key]); });
    rows.push({ el, spec });
    form.append(el);
  }
  refresh();
  return form;
}

function labelEl(spec, id, extra) {
  return h('label', { class: 'lab', for: id }, h('span', {}, spec.label, spec.required ? h('span', { class: 'req' }, ' *') : null), extra);
}

function field(spec, vals, changed) {
  const id = `f${++n}`;
  const help = spec.help ? h('div', { class: 'help' }, spec.help) : null;
  const v = vals[spec.key];

  if (spec.type === 'bool') {
    const input = h('input', { type: 'checkbox', role: 'switch', id, checked: !!v });
    input.addEventListener('change', () => { vals[spec.key] = input.checked; changed(); });
    return h('div', { class: 'field row' },
      h('div', { class: 'txt' }, h('label', { class: 'lab', for: id }, spec.label), help),
      h('span', { class: 'switch' }, input, h('i')));
  }

  let input;
  let out = null;
  if (spec.type === 'select') {
    input = h('select', { id }, spec.options.map((o) => h('option', { value: o.value }, o.label)));
    input.value = String(v ?? '');
    input.addEventListener('change', () => { vals[spec.key] = input.value; changed(); });
  } else if (spec.type === 'textarea' || spec.type === 'json') {
    input = h('textarea', { id, placeholder: spec.placeholder || (spec.type === 'json' ? 'JSON' : '') });
    input.value = typeof v === 'string' ? v : (v == null ? '' : JSON.stringify(v));
    input.addEventListener('input', () => { vals[spec.key] = input.value; changed(); });
  } else if (spec.type === 'range') {
    out = h('span', { class: 'out' }, String(v));
    input = h('input', { type: 'range', id, min: spec.min, max: spec.max, step: spec.step || 1 });
    input.value = v;
    input.addEventListener('input', () => { vals[spec.key] = Number(input.value); out.textContent = input.value; changed(); });
  } else if (spec.type === 'number') {
    input = h('input', { type: 'number', id, min: spec.min ?? undefined, max: spec.max ?? undefined, step: spec.step || 'any', placeholder: spec.placeholder || '' });
    input.value = v ?? '';
    input.addEventListener('input', () => { vals[spec.key] = input.value === '' ? '' : Number(input.value); changed(); });
  } else {
    input = h('input', { type: spec.type === 'password' ? 'password' : 'text', id, placeholder: spec.placeholder || '', autocomplete: 'off', spellcheck: 'false' });
    input.value = v ?? '';
    input.addEventListener('input', () => { vals[spec.key] = input.value; changed(); });
  }
  return h('div', { class: 'field' }, labelEl(spec, id, out), input, help);
}
