// Atalhos do teclado: sequências de letras digitadas (como no CAD e no Revit: L, MV, VG…) e
// combinações com Ctrl/Alt ou teclas de função (Ctrl+S, F3…). Aqui ficam só as regras puras:
// normalizar, detectar conflitos e reconhecer a sequência que está sendo digitada.

/** Atalhos de cada comando (id do comando → atalhos normalizados). */
export type ShortcutMap = Record<string, string[]>;

const FKEY = /^F([1-9]|1[0-2])$/;
const LETTERS = /^[A-Z]{1,4}$/;

/** Combinação de teclas (Ctrl/Alt/Shift + tecla, ou tecla de função), ao contrário de letras digitadas. */
export function isChord(s: string): boolean {
  return s.includes("+") || FKEY.test(s);
}

/**
 * Normaliza um atalho escrito pelo usuário: "mv" → "MV", "ctrl + s" → "Ctrl+S",
 * "shift+ctrl+z" → "Ctrl+Shift+Z", "f3" → "F3". Devolve null se não for válido.
 */
export function normalizeShortcut(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, "");
  if (!s) return null;
  if (!s.includes("+") || s === "+") {
    const up = s.toUpperCase();
    if (FKEY.test(up)) return up;
    return LETTERS.test(up) ? up : null;
  }
  const parts = s.split("+").filter(Boolean);
  if (parts.length < 2) return null;
  let ctrl = false;
  let alt = false;
  let shift = false;
  let key: string | null = null;
  for (const p of parts) {
    const l = p.toLowerCase();
    if (l === "ctrl" || l === "control" || l === "cmd" || l === "meta")
      ctrl = true;
    else if (l === "alt") alt = true;
    else if (l === "shift") shift = true;
    else if (key) return null;
    else key = p.toUpperCase();
  }
  if (!key || !(FKEY.test(key) || /^[A-Z0-9]$/.test(key))) return null;
  // Shift sozinho com letra seria só uma maiúscula: exige Ctrl ou Alt (exceto teclas de função).
  if (!ctrl && !alt && !FKEY.test(key)) return null;
  return [ctrl && "Ctrl", alt && "Alt", shift && "Shift", key]
    .filter(Boolean)
    .join("+");
}

/** Lista "MV, Ctrl+S" → atalhos normalizados (descarta os inválidos e repetidos). */
export function parseShortcutList(text: string): {
  ok: string[];
  bad: string[];
} {
  const ok: string[] = [];
  const bad: string[] = [];
  for (const piece of text.split(/[,;]/)) {
    if (!piece.trim()) continue;
    const n = normalizeShortcut(piece);
    if (!n) bad.push(piece.trim());
    else if (!ok.includes(n)) ok.push(n);
  }
  return { ok, bad };
}

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Combinação de uma tecla pressionada (null quando é letra simples, que entra na sequência). */
export function chordOfEvent(e: KeyLike): string | null {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (FKEY.test(k))
    return [mod && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", k]
      .filter(Boolean)
      .join("+");
  if (!mod && !e.altKey) return null;
  if (!/^[A-Z0-9]$/.test(k)) return null;
  return [mod && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", k]
    .filter(Boolean)
    .join("+");
}

/** Atalhos em vigor: os padrões com as mudanças do usuário por comando. */
export function effectiveShortcuts(
  defaults: ShortcutMap,
  overrides: ShortcutMap | null | undefined,
): ShortcutMap {
  const out: ShortcutMap = {};
  for (const id of Object.keys(defaults))
    out[id] =
      overrides && Array.isArray(overrides[id]) ? overrides[id] : defaults[id];
  return out;
}

/** Atalho → comandos que o usam (só os repetidos, com mais de um comando). */
export function shortcutConflicts(map: ShortcutMap): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const [id, list] of Object.entries(map))
    for (const s of list) by.set(s, [...(by.get(s) ?? []), id]);
  return new Map([...by].filter(([, ids]) => ids.length > 1));
}

/** Atalho → comando (o primeiro, em caso de conflito). */
export function shortcutIndex(map: ShortcutMap): Map<string, string> {
  const idx = new Map<string, string>();
  for (const [id, list] of Object.entries(map))
    for (const s of list) if (!idx.has(s)) idx.set(s, id);
  return idx;
}

export interface SequenceState {
  /** Comando cuja sequência é exatamente a digitada. */
  exact: string | null;
  /** Há sequências mais longas começando com o que foi digitado (então espera mais letras). */
  longer: boolean;
}

/** O que a sequência digitada (letras maiúsculas) significa até agora. */
export function sequenceState(
  typed: string,
  index: Map<string, string>,
): SequenceState {
  let longer = false;
  for (const s of index.keys())
    if (!isChord(s) && s.length > typed.length && s.startsWith(typed))
      longer = true;
  const exact = index.get(typed) ?? null;
  return { exact: exact && !isChord(typed) ? exact : null, longer };
}

/**
 * Próxima letra digitada: devolve a sequência atualizada e, quando não há como continuar, o
 * comando a executar já. Uma letra que não continua nenhuma sequência recomeça a partir dela.
 */
export function typeLetter(
  typed: string,
  letter: string,
  index: Map<string, string>,
): { typed: string; run: string | null } {
  const next = typed + letter.toUpperCase();
  const st = sequenceState(next, index);
  if (st.exact && !st.longer) return { typed: "", run: st.exact };
  if (st.exact || st.longer) return { typed: next, run: null };
  if (!typed) return { typed: "", run: null };
  return typeLetter("", letter, index);
}
