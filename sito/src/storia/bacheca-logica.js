// La bacheca delle idee: la parte "pura", senza three.js né pagina (si prova con node: tests/bacheca.test.mjs).
// - quali idee appendere (le tue prima, poi quelle degli altri, niente doppioni, al massimo N)
// - dove appenderle (una griglia un po' storta, sempre uguale per lo stesso insieme di idee)
// - come andare a capo sul bigliettino
// - i "mi piace": uno per idea per dispositivo, salvati nel browser

// impronta corta e stabile di un'idea (domanda + testo): serve per i mi piace e per il seme della disposizione
export function idIdea(domanda, testo) {
  let h = 5381;
  const s = `${domanda}\u0001${testo}`;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// numeri a caso ma ripetibili (mulberry32)
export function casuale(seme) {
  let a = seme >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// la domanda accorciata per l'intestazione del bigliettino: si taglia su uno spazio e si mettono i puntini
export function abbrevia(testo, max = 44) {
  const t = String(testo ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,;:.!?«»"-]+$/, '')}…`;
}

// Le idee da appendere.
//   altre: [{ domanda, testo }] dall'archivio online (già moderate: solo quelle visibili), le più recenti prima
//   locali: { [domanda]: [{ testo, mio, quando }] } le idee scritte su questo dispositivo (src/storia/idee.js)
//   domande: [{ id, domanda }] per l'intestazione abbreviata
// Restituisce [{ id, domanda, breve, testo, mia }]: prima le tue (le più recenti, al massimo maxMie), poi le altre.
export function scegliIdee({ altre = [], locali = {}, domande = [], max = 14, maxMie = 4, lunghezzaDomanda = 44 } = {}) {
  const testoDomanda = new Map(domande.map((d) => [d.id, d.domanda]));
  const voce = (domanda, testo, mia) => ({ id: idIdea(domanda, testo), domanda, breve: abbrevia(testoDomanda.get(domanda) ?? '', lunghezzaDomanda), testo, mia });
  const visti = new Set();
  const mie = [];
  for (const [domanda, lista] of Object.entries(locali ?? {})) {
    for (const [i, x] of (Array.isArray(lista) ? lista : []).entries()) {
      const testo = String(x?.testo ?? '').trim();
      if (!testo) continue;
      mie.push({ domanda, testo, quando: x.quando ?? 0, ordine: i });
    }
  }
  mie.sort((a, b) => (b.quando - a.quando) || (a.ordine - b.ordine));
  const out = [];
  for (const m of mie) {
    if (out.length >= Math.min(max, maxMie)) break;
    const k = idIdea(m.domanda, m.testo);
    if (visti.has(k)) continue;
    visti.add(k);
    out.push(voce(m.domanda, m.testo, true));
  }
  // le tue idee arrivano anche dall'archivio: lì non si sa chi le ha scritte, si riconoscono dal testo
  for (const m of mie) visti.add(idIdea(m.domanda, m.testo));
  for (const a of altre) {
    if (out.length >= max) break;
    const testo = String(a?.testo ?? '').trim();
    if (!testo) continue;
    const k = idIdea(a.domanda, testo);
    if (visti.has(k)) continue;
    visti.add(k);
    out.push(voce(a.domanda, testo, false));
  }
  return out;
}

// Dove appendere n bigliettini su una bacheca larga `rapporto` volte la sua altezza. Coordinate normalizzate 0..1
// (x verso destra, y verso il basso) del centro, larghezza e altezza del foglio (frazioni della bacheca), rotazione in
// radianti. Griglia con un po' di disordine: nessun foglio esce dal bordo, i vicini si sovrappongono al massimo un poco.
export function disponi(n, { rapporto = 1.5, seme = 1, margine = 0.05, storto = 0.11 } = {}) {
  if (n <= 0) return [];
  const rnd = casuale(seme);
  // colonne e righe: celle il più possibile quadrate
  let cols = Math.max(1, Math.round(Math.sqrt(n * rapporto)));
  let rows = Math.ceil(n / cols);
  while (cols > 1 && Math.ceil(n / (cols - 1)) === rows) cols--;
  if (n === 1) { cols = 1; rows = 1; }
  const cw = (1 - 2 * margine) / cols, ch = (1 - 2 * margine) / rows;
  // il foglio: quadrato (in metri) e un po' più piccolo della cella
  const lato = Math.min(cw * rapporto, ch) * (n === 1 ? 0.62 : 0.86);
  const w = lato / rapporto, h = lato;
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), c = i % cols;
    const inRiga = r === rows - 1 ? n - r * cols : cols;     // l'ultima riga, se è corta, sta al centro
    const off = (cols - inRiga) / 2;
    const rot = (rnd() * 2 - 1) * storto;
    // ingombro del foglio ruotato: il gioco del disordine non lo porta mai fuori dalla bacheca
    const ew = (w * Math.abs(Math.cos(rot)) + (h / rapporto) * Math.abs(Math.sin(rot))) / 2;
    const eh = (h * Math.abs(Math.cos(rot)) + w * rapporto * Math.abs(Math.sin(rot))) / 2;
    let x = margine + (c + off + 0.5) * cw + (rnd() * 2 - 1) * cw * 0.12;
    let y = margine + (r + 0.5) * ch + (rnd() * 2 - 1) * ch * 0.1;
    x = Math.min(1 - ew - 0.01, Math.max(ew + 0.01, x));
    y = Math.min(1 - eh - 0.01, Math.max(eh + 0.01, y));
    out.push({ x, y, w, h, rot, pin: rnd() });
  }
  return out;
}

// Il seme della disposizione: lo stesso insieme di idee si dispone sempre allo stesso modo
export function semeDi(idee) {
  let h = 7;
  for (const x of idee) h = (Math.imul(h, 31) + parseInt(x.id, 36)) >>> 0;
  return h || 1;
}

// A capo per larghezza: `misura(s)` restituisce la larghezza di una stringa (sul canvas: ctx.measureText(s).width).
// Al massimo `righe` righe: l'ultima finisce con i puntini se il testo non ci sta.
export function aCapo(testo, larghezza, misura, righe = Infinity) {
  const parole = String(testo ?? '').split(/\s+/).filter(Boolean);
  const out = [];
  let riga = '';
  const spezza = (p) => {                                   // una parola più lunga della riga si spezza
    let pezzo = '';
    for (const ch of p) { if (pezzo && misura(pezzo + ch) > larghezza) { out.push(pezzo); pezzo = ch; } else pezzo += ch; }
    return pezzo;
  };
  for (const p of parole) {
    const prova = riga ? `${riga} ${p}` : p;
    if (misura(prova) <= larghezza) { riga = prova; continue; }
    if (riga) out.push(riga);
    riga = misura(p) > larghezza ? spezza(p) : p;
  }
  if (riga) out.push(riga);
  if (out.length <= righe) return out;
  const taglio = out.slice(0, righe);
  let ultima = taglio[righe - 1];
  while (ultima && misura(`${ultima}…`) > larghezza) ultima = ultima.slice(0, -1).trimEnd();
  taglio[righe - 1] = `${ultima}…`;
  return taglio;
}

// I mi piace di questo dispositivo: uno per idea, si può togliere. `storage` è localStorage (o un finto per i test).
export const CHIAVE_MIPIACE = 'circolo.bacheca.mipiace.v1';
export class MiPiace {
  constructor(storage = null, chiave = CHIAVE_MIPIACE) {
    this.storage = storage;
    this.chiave = chiave;
    this.set = new Set();
    try {
      const v = JSON.parse(storage?.getItem(chiave) || '[]');
      if (Array.isArray(v)) for (const id of v) if (typeof id === 'string') this.set.add(id);
    } catch { /* niente salvataggi */ }
  }

  ha(id) { return this.set.has(id); }
  get quanti() { return this.set.size; }

  // mette o toglie il mi piace; restituisce lo stato nuovo
  cambia(id) {
    if (this.set.has(id)) this.set.delete(id); else this.set.add(id);
    try { this.storage?.setItem(this.chiave, JSON.stringify([...this.set].slice(-500))); } catch { /* resta per questa visita */ }
    return this.set.has(id);
  }
}

// Il bigliettino più vicino a un punto della bacheca (u, v in 0..1, v verso il basso): per aprire il lettore proprio
// sul foglio che si sta guardando
export function piuVicino(posti, u, v, rapporto = 1.5) {
  let best = -1, d = Infinity;
  posti.forEach((p, i) => {
    const dd = ((p.x - u) * rapporto) ** 2 + (p.y - v) ** 2;
    if (dd < d) { d = dd; best = i; }
  });
  return best;
}
