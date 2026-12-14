// État partagé de l'application + sauvegarde des conversations dans le navigateur.
export const bus = new EventTarget();

export function lsGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
export function lsSet(key, value) { try { localStorage.setItem(key, value); } catch { /* stockage plein ou bloqué */ } }

export const S = {
  config: {},
  ollama: { ok: false, models: [], error: '', host: '' },
  tools: [],
  model: lsGet('atelier.model') || '',
  convos: [],
  current: null,
  streaming: false,
  liveTurn: null,
  abort: null,
  running: new Set(), // noms des outils en cours d'exécution (allume la diode ambre)
  view: null,         // outil ouvert dans le panneau de droite (null = liste)
  tab: 'settings',
};

const KEY = 'atelier.convos';

export function loadConvos() {
  try { S.convos = JSON.parse(lsGet(KEY) || '[]'); } catch { S.convos = []; }
  for (const c of S.convos) {
    for (const t of c.turns) {
      for (const p of t.parts || []) {
        if (p.type === 'tool' && p.state === 'running') { p.state = 'error'; p.text = 'Interrompu.'; }
      }
    }
  }
}

export function saveConvos() {
  let s = JSON.stringify(S.convos);
  while (s.length > 4_000_000 && S.convos.length > 1) { S.convos.pop(); s = JSON.stringify(S.convos); }
  lsSet(KEY, s);
}

export const currentConvo = () => S.convos.find((c) => c.id === S.current) || null;
