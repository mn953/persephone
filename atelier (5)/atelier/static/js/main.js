// Point d'entrée : charge l'état depuis le serveur, branche les boutons.
import { S, bus, lsGet, lsSet, loadConvos, currentConvo } from './store.js';
import { $, h, icon, api, toast } from './util.js';
import { buildForm } from './form.js';
import { initChat, renderLog, renderConvos, renderComposer, newChat } from './chat.js';
import { initTools, renderRack } from './tools.js';

const app = () => $('#app');

function applyTheme() {
  const t = lsGet('atelier.theme') || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = t;
}

function renderModels() {
  const sel = $('#model');
  const models = S.ollama.models;
  if (!models.length) {
    sel.replaceChildren(h('option', { value: '' }, S.ollama.ok ? 'Aucun modèle installé' : 'Ollama injoignable'));
    S.model = '';
  } else {
    sel.replaceChildren(...models.map((m) => h('option', { value: m.name }, m.params ? `${m.name} (${m.params})` : m.name)));
    if (!models.some((m) => m.name === S.model)) S.model = models[0].name;
    sel.value = S.model;
  }
  $('#ollama-led').dataset.s = S.ollama.ok ? 'on' : 'err';
  $('#ollama-led').title = S.ollama.ok ? `Connecté à Ollama (${S.ollama.host})` : (S.ollama.error || 'Ollama injoignable');
}

function renderRackButton() {
  const n = S.tools.filter((t) => t.enabled).length;
  const b = $('#toggle-rack');
  b.replaceChildren(icon('tools', 17), `Outils (${n})`);
}

async function loadState() {
  const st = await api('GET', '/state');
  S.config = st.config;
  S.ollama = st.ollama;
  S.tools = st.tools;
  renderModels();
  renderRack();
  renderRackButton();
  renderComposer();
  if (!S.current || !S.convos.some((c) => c.id === S.current)) renderLog();
}

// ── réglages ──
const SETTINGS_SPECS = [
  { key: 'ollama_host', label: 'Adresse d’Ollama', type: 'text', help: 'Par défaut http://127.0.0.1:11434' },
  { key: 'system', label: 'Instructions pour le modèle', type: 'textarea', help: 'Son rôle et son ton. La date et l’heure sont ajoutées automatiquement.' },
  { key: 'temperature', label: 'Créativité', type: 'range', min: 0, max: 2, step: 0.1, help: 'Bas : réponses sobres et stables. Haut : réponses variées.' },
  { key: 'num_ctx', label: 'Taille du contexte (tokens)', type: 'number', min: 512, max: 262144, step: 512, help: 'Mémoire de la conversation. Plus grand = plus de RAM utilisée par Ollama.' },
  { key: 'tool_mode', label: 'Appel des outils', type: 'select', options: [
    { value: 'auto', label: 'Automatique' }, { value: 'native', label: 'Natif (fonction d’Ollama)' }, { value: 'prompt', label: 'Par texte (modèles sans outils)' }],
  help: 'Automatique : Atelier détecte si le modèle gère les outils et bascule en mode texte sinon (cas de DeepSeek R1).' },
  { key: 'max_rounds', label: 'Appels d’outils d’affilée (maximum)', type: 'number', min: 1, max: 20, step: 1 },
  { key: 'creation_outils', label: 'Laisser le modèle proposer de nouveaux outils', type: 'bool', help: 'S’il lui manque un outil, il analyse le besoin, vérifie ce qui existe déjà, écrit le script et te le soumet. Rien n’est installé sans ton clic sur « Installer ».' },
  { key: 'theme', label: 'Apparence', type: 'select', options: [{ value: 'auto', label: 'Comme le système' }, { value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }] },
];
let settingsVals = {};

function openSettings() {
  settingsVals = { ...S.config, theme: lsGet('atelier.theme') || 'auto' };
  $('#settings-form').replaceChildren(buildForm(SETTINGS_SPECS, settingsVals));
  $('#dlg-settings').showModal();
}

async function saveSettings() {
  const { theme, ...config } = settingsVals;
  lsSet('atelier.theme', theme);
  applyTheme();
  try {
    S.config = await api('POST', '/config', config);
    $('#dlg-settings').close();
    await loadState();
    toast('Réglages enregistrés');
  } catch (e) { toast(e.message); }
}

// ── démarrage ──
async function boot() {
  applyTheme();
  $('#brand-mark').replaceChildren(icon('mark', 26));
  $('#new-chat').replaceChildren(icon('plus', 16), 'Nouvelle conversation');
  $('#open-settings').replaceChildren(icon('gear', 17), 'Réglages');
  $('#toggle-side').replaceChildren(icon('menu'));
  for (const b of document.querySelectorAll('[data-close]')) {
    if (!b.textContent.trim()) b.replaceChildren(icon('close'));
    b.addEventListener('click', () => b.closest('dialog').close());
  }

  loadConvos();
  initChat();
  initTools();

  $('#new-chat').addEventListener('click', () => { newChat(); app().classList.remove('open-side'); });
  $('#open-settings').addEventListener('click', () => { app().classList.remove('open-side'); openSettings(); });
  $('#settings-save').addEventListener('click', saveSettings);
  $('#toggle-side').addEventListener('click', () => app().classList.toggle('open-side'));
  $('#toggle-rack').addEventListener('click', () => app().classList.toggle('open-rack'));
  $('#scrim').addEventListener('click', () => app().classList.remove('open-side', 'open-rack'));
  $('#model').addEventListener('change', (e) => { S.model = e.target.value; lsSet('atelier.model', S.model); renderComposer(); if (!currentConvo()?.turns.length) renderLog(); });
  bus.addEventListener('open-settings', openSettings);
  bus.addEventListener('reload-state', () => loadState().catch((e) => toast(e.message)));
  bus.addEventListener('tools', renderRackButton);

  renderConvos();
  try { await loadState(); }
  catch (e) { toast(`Serveur injoignable : ${e.message}`, 6000); }
  $('#prompt').focus();
}

boot();
