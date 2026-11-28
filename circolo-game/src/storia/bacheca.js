// La bacheca delle idee: un pannello di sughero sul muro sud del circolo, tra la porta d'ingresso e la prima finestra,
// con appesi i bigliettini delle idee lasciate nella scatola nera (capitolo 3 della storia, src/storia/scatola.js).
//
// - Tutta la bacheca (sughero e bigliettini) è UNA texture disegnata su canvas: due mesh in tutto (cornice + sughero),
//   due draw call qualunque sia il numero di idee. Si ridisegna solo quando cambia qualcosa (idee nuove, un mi piace).
// - Solo idee visibili: arrivano dall'archivio online (src/storia/idee.js, il foglio Google filtra la colonna "visibile")
//   più quelle scritte su questo dispositivo, segnate "la tua". Senza archivio o senza idee: un biglietto di Lyuce.
// - Finché Black Box è chiuso (src/accesso.js) la bacheca è coperta da un telo nero col logo, come la scatola nera chiusa
//   sul biliardo: si vede che c'è qualcosa, non si legge niente.
// - E (o tocco) apre il lettore: il bigliettino guardato ingrandito, frecce per scorrere, un mi piace per idea per
//   dispositivo (solo locale: l'archivio online non conta i mi piace).
import * as THREE from 'three';
import { aperto } from '../accesso.js';
import { STORIA } from './contenuti.js';
import { Idee } from './idee.js';
import { scegliIdee, disponi, semeDi, aCapo, MiPiace, piuVicino } from './bacheca-logica.js';

export const BACHECA = {
  // sul muro sud (faccia interna a z = 4.0), tra la porta d'ingresso (x da -3.98 a -3.02) e la prima finestra (da -0.10)
  centro: [-1.55, 1.6, 3.982], rotY: Math.PI,
  larghezza: 1.5, altezza: 1.0, cornice: 0.05,
  range: 2.4,
  max: 14, maxMie: 4,
  ricarica: 90,                              // secondi tra una lettura dell'archivio e l'altra (solo se ci si avvicina)
  testi: {
    leggi: 'Leggi la bacheca',
    coperta: 'La bacheca',
    copertaToast: 'Un telo nero copre la bacheca, come la scatola sul biliardo. Si scopre quando esce Black Box.',
    lyuceVuota: 'Ancora niente. Scrivi tu la prima.',
    lyuceSoloTu: 'Per ora ci sei solo tu. Gli altri arrivano, prima o poi.',
    lyuceFirma: '— Lyuce',
    tua: 'La tua',
    miPiace: 'Mi piace', tiPiace: 'Ti piace',
    chiudi: 'Chiudi',
    aiuto: '← → per scorrere · Spazio: mi piace · E o Esc per chiudere',
    aiutoTouch: 'Scorri col dito per cambiare bigliettino',
    sottotitolo: 'Le idee lasciate nella scatola nera',
    telo: 'Il mezzo arriva presto',
  },
};

const CARTE = ['#f6efdc', '#fbf3c4', '#f9e0d6', '#dfeaf2', '#e6f0d8', '#f3e6f5'];
const SPILLI = ['#d8332a', '#2a6fd8', '#2fa35a', '#e8b21e', '#e0189f'];
const MIA = '#ffe36e';
const FUCSIA = '#ff17e4';

export function creaBacheca(ctx) {
  const cfg = BACHECA, T = cfg.testi;
  const touch = ctx.ui?.isTouchOnly?.() ?? matchMedia('(pointer: coarse)').matches;
  const idee = new Idee(STORIA.blackbox);
  const domandaDi = new Map(STORIA.blackbox.domande.map((d) => [d.id, d.domanda]));
  let mipiace = null;
  try { mipiace = new MiPiace(localStorage); } catch { mipiace = new MiPiace(null); }

  // ------------------------------------------------------------------ la bacheca nella scena
  const R = cfg.larghezza / cfg.altezza;
  const canvas = document.createElement('canvas');
  const H = touch ? 640 : 1024;                       // sul telefono metà dei pixel: il testo si legge nel lettore
  canvas.height = H; canvas.width = Math.round(H * R);
  const g2 = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, ctx.renderer?.capabilities?.getMaxAnisotropy?.() ?? 1);

  const gruppo = new THREE.Group();
  gruppo.name = 'Bacheca_Idee';
  gruppo.position.set(...cfg.centro);
  gruppo.rotation.y = cfg.rotY;
  const legno = new THREE.MeshStandardMaterial({ color: 0x4a2c17, roughness: 0.62, metalness: 0 });
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(cfg.larghezza + 2 * cfg.cornice, cfg.altezza + 2 * cfg.cornice, 0.03), legno);
  cornice.position.z = 0.015;
  cornice.name = 'Bacheca_Cornice';
  const sughero = new THREE.Mesh(new THREE.PlaneGeometry(cfg.larghezza, cfg.altezza),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 }));
  sughero.position.z = 0.0312;
  sughero.name = 'Bacheca_Sughero';
  gruppo.add(cornice, sughero);
  ctx.scene.add(gruppo);
  gruppo.updateMatrixWorld(true);
  for (const m of [cornice, sughero]) { m.receiveShadow = false; m.castShadow = false; }

  // ------------------------------------------------------------------ stato
  let stato = null;                  // 'chiusa' | 'aperta'
  let fogli = [];                    // [{ id, domanda, breve, testo, mia, lyuce }]
  let posti = [];                    // disponi(...)
  let altre = [];                    // ultime idee dall'archivio
  let lettoAlle = -Infinity, firmaLocale = '', caricando = false;
  let logo = null;                   // il logo di Black Box per il telo (si scarica solo se serve)

  const firmaDiLocale = () => { try { return localStorage.getItem('circolo.blackbox.idee.v1') || ''; } catch { return ''; } };

  function componi() {
    idee.ricaricaLocale();
    const scelte = scegliIdee({ altre, locali: idee.local, domande: STORIA.blackbox.domande, max: cfg.max, maxMie: cfg.maxMie });
    const altri = scelte.filter((x) => !x.mia).length;
    if (!altri) {
      // nessuna idea di altri (niente archivio online, o archivio vuoto): il biglietto di Lyuce, accanto alle tue
      const tue = scelte.length > 0;
      scelte.push({ id: 'lyuce', lyuce: true, domanda: '', breve: 'Lyuce', testo: tue ? T.lyuceSoloTu : T.lyuceVuota, mia: false });
    }
    fogli = scelte;
    posti = disponi(fogli.length, { rapporto: R, seme: semeDi(fogli) });
  }

  async function carica(forza = false) {
    if (!aperto('blackbox')) { if (stato !== 'chiusa') { stato = 'chiusa'; disegna(); } return; }
    const ora = performance.now() / 1000;
    const firma = firmaDiLocale();
    const scaduto = forza || ora - lettoAlle > cfg.ricarica;
    if (stato === 'aperta' && !scaduto && firma === firmaLocale) return;
    firmaLocale = firma;
    if (scaduto && idee.online && !caricando) {
      caricando = true;
      lettoAlle = ora;
      try { altre = await idee.tutte(40); } finally { caricando = false; }
    }
    stato = 'aperta';
    componi();
    disegna();
    if (lettore.aperto) lettore.mostra();
  }

  // ------------------------------------------------------------------ disegno (canvas → texture)
  const fontPronti = (document.fonts?.load
    ? Promise.all([document.fonts.load('600 40px Oswald'), document.fonts.load('400 40px "Source Sans 3"'), document.fonts.load('700 40px Oswald')])
    : Promise.resolve()).catch(() => {});
  fontPronti.then(() => disegna());

  // sughero: base calda e granelli ripetibili (stesso seme, stesso sughero)
  let sugheroBase = null;
  function preparaSughero() {
    const c = document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(c.width / 2, c.height / 2, c.height * 0.2, c.width / 2, c.height / 2, c.width * 0.7);
    gr.addColorStop(0, '#c08d57'); gr.addColorStop(1, '#9c6b3c');
    g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
    let s = 12345;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const n = Math.round(c.width * c.height / 90);
    for (let i = 0; i < n; i++) {
      const v = rnd();
      g.fillStyle = v < 0.5 ? `rgba(70,40,15,${0.12 + rnd() * 0.25})` : `rgba(235,195,140,${0.1 + rnd() * 0.25})`;
      const r = (0.5 + rnd() * 1.6) * (c.height / 1024);
      g.fillRect(rnd() * c.width, rnd() * c.height, r * 2, r * 2);
    }
    // ombra della cornice sul sughero
    const ombra = (x0, y0, x1, y1) => { const l = g.createLinearGradient(x0, y0, x1, y1); l.addColorStop(0, 'rgba(0,0,0,.35)'); l.addColorStop(1, 'rgba(0,0,0,0)'); return l; };
    const e = c.height * 0.035;
    g.fillStyle = ombra(0, 0, 0, e); g.fillRect(0, 0, c.width, e);
    g.fillStyle = ombra(0, 0, e, 0); g.fillRect(0, 0, e, c.height);
    sugheroBase = c;
  }

  function spillo(g, x, y, r, colore) {
    g.save();
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.beginPath(); g.arc(x + r * 0.35, y + r * 0.45, r, 0, Math.PI * 2); g.fill();
    const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, colore); gr.addColorStop(1, '#00000088');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  function cuore(g, x, y, s, colore) {
    g.save();
    g.fillStyle = colore;
    g.beginPath();
    g.moveTo(x, y + s * 0.35);
    g.bezierCurveTo(x - s * 0.6, y - s * 0.1, x - s * 0.3, y - s * 0.55, x, y - s * 0.22);
    g.bezierCurveTo(x + s * 0.3, y - s * 0.55, x + s * 0.6, y - s * 0.1, x, y + s * 0.35);
    g.fill();
    g.restore();
  }

  // un bigliettino centrato in (0, 0), lato `L` pixel (quadrato)
  function foglio(g, f, L, indice) {
    const carta = f.mia ? MIA : f.lyuce ? '#f7dcef' : CARTE[indice % CARTE.length];
    g.save();
    g.shadowColor = 'rgba(30,15,5,.45)'; g.shadowBlur = L * 0.06; g.shadowOffsetX = L * 0.02; g.shadowOffsetY = L * 0.035;
    g.fillStyle = carta;
    g.fillRect(-L / 2, -L / 2, L, L);
    g.restore();
    // un filo di luce in alto, un'ombra in basso: la carta non è mai del tutto piatta
    const lu = g.createLinearGradient(0, -L / 2, 0, L / 2);
    lu.addColorStop(0, 'rgba(255,255,255,.25)'); lu.addColorStop(0.6, 'rgba(255,255,255,0)'); lu.addColorStop(1, 'rgba(90,60,20,.12)');
    g.fillStyle = lu; g.fillRect(-L / 2, -L / 2, L, L);
    const pad = L * 0.09, w = L - 2 * pad;
    let y = -L / 2 + pad * 1.15;
    // intestazione: la domanda abbreviata (o la firma di Lyuce)
    g.fillStyle = f.lyuce ? '#9b1b7e' : '#8a5a2b';
    g.textBaseline = 'top'; g.textAlign = 'left';
    const fh = L * 0.068;
    g.font = `600 ${fh}px Oswald, "Arial Narrow", sans-serif`;
    const testa = f.lyuce ? [STORIA.blackbox.titolo.toUpperCase()] : aCapo(f.breve.toUpperCase(), w, (s) => g.measureText(s).width, 2);
    for (const r of testa) { g.fillText(r, -L / 2 + pad, y); y += fh * 1.15; }
    y += L * 0.025;
    g.strokeStyle = 'rgba(138,90,43,.35)'; g.lineWidth = Math.max(1, L * 0.006);
    g.beginPath(); g.moveTo(-L / 2 + pad, y); g.lineTo(L / 2 - pad, y); g.stroke();
    y += L * 0.045;
    // il testo: il carattere più grande che ci sta
    const spazio = L / 2 - pad * (f.mia || f.lyuce ? 2.4 : 1.2) - y;
    let size = L * 0.13, righe = [];
    g.fillStyle = '#2b1d12';
    for (; size >= L * 0.072; size *= 0.92) {
      g.font = `400 ${size}px "Source Sans 3", Helvetica, Arial, sans-serif`;
      righe = aCapo(f.testo, w, (s) => g.measureText(s).width);
      if (righe.length * size * 1.18 <= spazio) break;
    }
    righe = aCapo(f.testo, w, (s) => g.measureText(s).width, Math.max(1, Math.floor(spazio / (size * 1.18))));
    for (const r of righe) { g.fillText(r, -L / 2 + pad, y); y += size * 1.18; }
    // timbro "la tua", firma di Lyuce, cuore del mi piace
    g.textBaseline = 'alphabetic';
    if (f.mia) {
      g.save();
      g.translate(-L / 2 + pad + L * 0.17, L / 2 - pad * 0.9);
      g.rotate(-0.12);
      g.font = `700 ${L * 0.085}px Oswald, sans-serif`;
      g.strokeStyle = '#e0189f'; g.fillStyle = '#e0189f'; g.lineWidth = Math.max(1.5, L * 0.012);
      const t = T.tua.toUpperCase(), tw = g.measureText(t).width;
      g.strokeRect(-tw / 2 - L * 0.03, -L * 0.085, tw + L * 0.06, L * 0.11);
      g.textAlign = 'center'; g.fillText(t, 0, -L * 0.005);
      g.restore();
    }
    if (f.lyuce) {
      g.font = `600 ${L * 0.08}px Oswald, sans-serif`;
      g.fillStyle = '#9b1b7e'; g.textAlign = 'right';
      g.fillText(T.lyuceFirma, L / 2 - pad, L / 2 - pad * 0.9);
    }
    if (!f.lyuce && mipiace.ha(f.id)) cuore(g, L / 2 - pad * 1.1, L / 2 - pad * 1.25, L * 0.13, '#d8332a');
  }

  function telo(g, W, Hc) {
    // un telo nero appuntato agli angoli, con le pieghe; sopra il logo di Black Box e una riga
    const m = Hc * 0.05;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = Hc * 0.03; g.shadowOffsetY = Hc * 0.015;
    g.fillStyle = '#07070a';
    g.beginPath();
    g.moveTo(m, m); g.quadraticCurveTo(W / 2, m + Hc * 0.03, W - m, m);
    g.lineTo(W - m * 0.6, Hc - m * 0.4); g.quadraticCurveTo(W / 2, Hc - m * 1.3, m * 0.6, Hc - m * 0.4);
    g.closePath(); g.fill();
    g.restore();
    for (let i = 0; i < 7; i++) {                       // pieghe
      const x = m + (W - 2 * m) * (i + 0.5) / 7;
      const l = g.createLinearGradient(x - W * 0.05, 0, x + W * 0.05, 0);
      l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.5, 'rgba(255,255,255,.05)'); l.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = l; g.fillRect(x - W * 0.05, m * 1.4, W * 0.1, Hc - m * 2.6);
    }
    if (logo?.complete && logo.naturalWidth) {
      const lw = W * 0.56, lh = lw * logo.naturalHeight / logo.naturalWidth;
      g.drawImage(logo, (W - lw) / 2, Hc * 0.4 - lh / 2, lw, lh);
    } else {
      g.font = `700 ${Hc * 0.16}px Oswald, sans-serif`;
      g.fillStyle = FUCSIA; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = FUCSIA; g.shadowBlur = Hc * 0.04;
      g.fillText('BLACK BOX', W / 2, Hc * 0.4);
      g.shadowBlur = 0;
    }
    g.font = `600 ${Hc * 0.055}px Oswald, sans-serif`;
    g.fillStyle = 'rgba(241,230,210,.75)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(T.telo.toUpperCase(), W / 2, Hc * 0.66);
    const r = Hc * 0.022;
    for (const [x, y] of [[m * 1.5, m * 1.4], [W - m * 1.5, m * 1.4], [m * 1.3, Hc - m * 1.2], [W - m * 1.3, Hc - m * 1.2]]) spillo(g, x, y, r, FUCSIA);
  }

  function disegna() {
    if (!stato) return;
    if (!sugheroBase) preparaSughero();
    const g = g2, W = canvas.width, Hc = canvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(sugheroBase, 0, 0);
    if (stato === 'chiusa') {
      if (!logo) { logo = new Image(); logo.onload = () => { if (stato === 'chiusa') disegna(); }; logo.src = STORIA.bbLogo; }
      telo(g, W, Hc);
    } else {
      fogli.forEach((f, i) => {
        const p = posti[i], L = p.h * Hc;
        g.save();
        g.translate(p.x * W, p.y * Hc);
        g.rotate(p.rot);
        foglio(g, f, L, i);
        spillo(g, 0, -L / 2 + L * 0.06, L * 0.045, f.mia ? FUCSIA : SPILLI[Math.floor(p.pin * SPILLI.length)]);
        g.restore();
      });
    }
    tex.needsUpdate = true;
  }

  // ------------------------------------------------------------------ il lettore (bigliettino ingrandito)
  const lettore = creaLettore(ctx, {
    T, touch,
    fogli: () => fogli, domandaDi, mipiace,
    onMiPiace: () => disegna(),
  });

  // il punto della bacheca al centro della vista (per aprire il lettore sul foglio guardato)
  const ray = new THREE.Raycaster(), centro = new THREE.Vector2(0, 0);
  function foglioGuardato() {
    ray.setFromCamera(centro, ctx.camera);
    const h = ray.intersectObject(sughero, false)[0];
    if (!h?.uv) return 0;
    return Math.max(0, piuVicino(posti, h.uv.x, 1 - h.uv.y, R));
  }

  // ------------------------------------------------------------------ interazione
  let tick = 0;
  ctx.interactions.register('bacheca_idee', {
    range: cfg.range,
    label: () => (lettore.aperto ? null : stato === 'chiusa' ? T.coperta : stato === 'aperta' ? T.leggi : null),
    action: () => {
      if (stato === 'chiusa') { ctx.ui.toast(T.copertaToast, 5); return; }
      if (stato !== 'aperta') return;
      carica();                                          // le tue idee appena scritte compaiono subito
      lettore.apri(foglioGuardato());
    },
    update: (dt) => {
      tick += dt;
      if (tick < 1.5) return;
      tick = 0;
      // si controlla di rado: apertura di Black Box (data o modalità prova), idee nuove, archivio da rileggere se vicini
      const vicino = ctx.player?.position ? ctx.player.position.distanceTo(gruppo.position) < 6 : true;
      if (!aperto('blackbox')) { if (stato !== 'chiusa') carica(); return; }
      if (stato !== 'aperta' || firmaDiLocale() !== firmaLocale || (vicino && performance.now() / 1000 - lettoAlle > cfg.ricarica)) carica();
    },
  });
  ctx.interactions.addTarget(gruppo, 'bacheca_idee');
  carica(true);

  return {
    gruppo,
    get stato() { return stato; },
    get fogli() { return fogli; },
    get lettoreAperto() { return lettore.aperto; },
    ricarica: () => carica(true),
    apri: (i = 0) => { if (stato === 'aperta') lettore.apri(i); },
    chiudi: () => lettore.chiudi(),
  };
}

// ------------------------------------------------------------------ il lettore
const CSS = `
  #bacheca-lettore { position: fixed; inset: 0; z-index: 20; display: grid; place-items: center; background: rgba(15,8,3,.72);
    font-family: var(--body, sans-serif); color: #2b1d12; touch-action: none; user-select: none; -webkit-user-select: none; padding: 16px; }
  #bacheca-lettore[hidden] { display: none; }
  #bacheca-lettore .foglio { position: relative; width: min(440px, 100%, calc((100vh - 120px) * 1.05)); aspect-ratio: 1 / 1; max-height: calc(100vh - 110px);
    background: #f6efdc; padding: 9% 9% 7%; box-sizing: border-box; display: flex; flex-direction: column;
    box-shadow: 0 18px 50px rgba(0,0,0,.55); transition: transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s; }
  #bacheca-lettore .foglio.via { opacity: 0; }
  #bacheca-lettore .spillo { position: absolute; top: 3%; left: 50%; width: 22px; height: 22px; margin-left: -11px; border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #fff 0 10%, var(--sp, #d8332a) 30%, #0008 100%); box-shadow: 3px 4px 4px rgba(0,0,0,.35); }
  #bacheca-lettore .dom { font: 600 clamp(13px, 2.3vh, 17px)/1.3 var(--display, sans-serif); letter-spacing: .06em; text-transform: uppercase; color: #8a5a2b;
    border-bottom: 1px solid rgba(138,90,43,.35); padding: 4px 0 10px; margin: 0 0 12px; }
  #bacheca-lettore .txt { font-size: clamp(17px, 3.4vh, 26px); line-height: 1.35; flex: 1; overflow-y: auto; overflow-wrap: anywhere; }
  #bacheca-lettore .piede { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; }
  #bacheca-lettore .tua { font: 700 15px var(--display, sans-serif); letter-spacing: .1em; text-transform: uppercase; color: #e0189f;
    border: 2px solid #e0189f; padding: 1px 8px; transform: rotate(-6deg); }
  #bacheca-lettore .firma { font: 600 17px var(--display, sans-serif); color: #9b1b7e; margin-left: auto; }
  #bacheca-lettore .cuore { margin-left: auto; font: 600 15px var(--display, sans-serif); letter-spacing: .04em; text-transform: uppercase;
    border: 1px solid #b8322a; color: #b8322a; background: transparent; border-radius: 999px; padding: 6px 14px; cursor: pointer; }
  #bacheca-lettore .cuore[aria-pressed="true"] { background: #d8332a; color: #fff; border-color: #d8332a; }
  #bacheca-lettore .cuore:active { transform: scale(.96); }
  #bacheca-lettore .barra { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 14px; color: #f1e6d2; }
  #bacheca-lettore .barra button { min-width: 46px; height: 46px; border-radius: 999px; border: 1px solid rgba(230,190,120,.6); background: rgba(28,18,11,.9);
    color: #f1e6d2; font: 600 22px var(--display, sans-serif); cursor: pointer; }
  #bacheca-lettore .barra button.x { font-size: 15px; letter-spacing: .06em; text-transform: uppercase; padding: 0 16px; }
  #bacheca-lettore .barra button:disabled { opacity: .35; cursor: default; }
  #bacheca-lettore button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
  #bacheca-lettore .num { font: 600 16px var(--display, sans-serif); letter-spacing: .08em; min-width: 64px; text-align: center; }
  #bacheca-lettore .aiuto { margin-top: 8px; font-size: 13px; color: rgba(241,230,210,.7); text-align: center; }
  #bacheca-lettore .tit { font: 600 13px var(--display, sans-serif); letter-spacing: .14em; text-transform: uppercase; color: #e6be78; margin-bottom: 12px; text-align: center; }
  @media (max-height: 520px) {
    #bacheca-lettore { grid-template-columns: auto auto; gap: 14px; padding: 8px; }
    #bacheca-lettore .tit, #bacheca-lettore .aiuto { display: none; }
    #bacheca-lettore .foglio { width: min(330px, calc(100vh - 24px)); max-height: calc(100vh - 16px); padding: 7% 7% 5%; }
    #bacheca-lettore .barra { flex-direction: column; margin: 0; gap: 10px; }
  }
  @media (prefers-reduced-motion: reduce) { #bacheca-lettore .foglio { transition: none; } }`;

function creaLettore(ctx, { T, touch, fogli, domandaDi, mipiace, onMiPiace }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = document.createElement('div');
  el.id = 'bacheca-lettore'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', T.leggi);
  el.innerHTML = `<div class="colonna"><div class="tit">${T.sottotitolo}</div>
      <div class="foglio"><span class="spillo"></span><p class="dom"></p><div class="txt"></div><div class="piede"></div></div>
      <div class="aiuto">${touch ? T.aiutoTouch : T.aiuto}</div></div>
    <div class="barra"><button class="prev" aria-label="Bigliettino precedente">‹</button><span class="num"></span>
      <button class="next" aria-label="Bigliettino successivo">›</button><button class="x">${T.chiudi}</button></div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const card = $('.foglio');
  let i = 0, aperto = false, sospeso = false, appena = false;
  const CARTE_L = ['#f6efdc', '#fbf3c4', '#f9e0d6', '#dfeaf2', '#e6f0d8', '#f3e6f5'];
  const SPILLI_L = ['#d8332a', '#2a6fd8', '#2fa35a', '#e8b21e', '#e0189f'];

  function mostra() {
    const lista = fogli();
    if (!lista.length) return;
    i = (i + lista.length) % lista.length;
    const f = lista[i];
    card.style.background = f.mia ? MIA : f.lyuce ? '#f7dcef' : CARTE_L[i % CARTE_L.length];
    card.style.transform = `rotate(${((i * 37) % 7 - 3) * 0.6}deg)`;
    card.querySelector('.spillo').style.setProperty('--sp', f.mia ? FUCSIA : SPILLI_L[i % SPILLI_L.length]);
    $('.dom').textContent = f.lyuce ? STORIA.blackbox.titolo : (domandaDi.get(f.domanda) ?? f.breve ?? '');
    $('.dom').hidden = !$('.dom').textContent;
    $('.txt').textContent = f.testo;
    const piede = $('.piede');
    piede.innerHTML = '';
    if (f.mia) { const s = document.createElement('span'); s.className = 'tua'; s.textContent = T.tua; piede.append(s); }
    if (f.lyuce) { const s = document.createElement('span'); s.className = 'firma'; s.textContent = T.lyuceFirma; piede.append(s); }
    else {
      const b = document.createElement('button');
      b.className = 'cuore'; b.type = 'button';
      const on = mipiace.ha(f.id);
      b.setAttribute('aria-pressed', String(on));
      b.textContent = `♥ ${on ? T.tiPiace : T.miPiace}`;
      b.addEventListener('click', (e) => { e.stopPropagation(); piace(); });
      piede.append(b);
    }
    $('.num').textContent = `${i + 1} / ${lista.length}`;
    $('.prev').disabled = $('.next').disabled = lista.length < 2;
  }

  function vai(d) {
    if (fogli().length < 2) return;
    i += d;
    card.classList.add('via');
    setTimeout(() => { mostra(); card.classList.remove('via'); }, 110);
  }

  function piace() {
    const f = fogli()[i];
    if (!f || f.lyuce) return;
    mipiace.cambia(f.id);
    navigator.vibrate?.(20);
    mostra();
    onMiPiace();
  }

  // Mentre il lettore è aperto i tasti, il mouse e il pointer lock non arrivano al gioco: ascoltatori in fase di
  // cattura su window, che passano per primi (così main.js non si tocca e niente pausa quando il cursore si libera)
  const tasti = (e) => {
    if (!aperto) return;
    if (e.target?.closest?.('#pause')) return;
    e.stopImmediatePropagation();
    const k = e.code;
    // il tasto E del telefono arriva come evento su window: lì il gioco lo sente prima di noi e lo stesso evento,
    // che ha appena aperto il lettore, non deve richiuderlo
    if (k === 'Escape' || (k === 'KeyE' && !e.repeat && !appena)) { e.preventDefault(); chiudi(); }
    else if (k === 'ArrowLeft' || k === 'KeyA') { e.preventDefault(); vai(-1); }
    else if (k === 'ArrowRight' || k === 'KeyD') { e.preventDefault(); vai(1); }
    else if ((k === 'Space' || k === 'KeyL') && !e.repeat) { e.preventDefault(); piace(); }
  };
  const blocca = (e) => { if (aperto) e.stopImmediatePropagation(); };
  window.addEventListener('keydown', tasti, true);
  window.addEventListener('mousemove', blocca, true);
  window.addEventListener('pointerlockchange', blocca, true);
  document.addEventListener('pointerlockchange', blocca, true);

  // scorrere col dito (o trascinare col mouse) sul bigliettino
  let x0 = null;
  card.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) x0 = e.clientX; });
  card.addEventListener('pointerup', (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) vai(dx < 0 ? 1 : -1);
  });
  card.addEventListener('pointercancel', () => { x0 = null; });
  $('.prev').addEventListener('click', () => vai(-1));
  $('.next').addEventListener('click', () => vai(1));
  $('.x').addEventListener('click', () => chiudi());
  el.addEventListener('click', (e) => { if (e.target === el) chiudi(); });

  function apri(n = 0) {
    if (aperto || !fogli().length) return;
    aperto = true;
    appena = true; setTimeout(() => { appena = false; }, 0);
    i = n;
    ctx.player?.clearInput?.();
    sospeso = !!ctx.interactions.suspended;
    ctx.interactions.suspended = true;
    ctx.ui?.setPrompt?.(null);
    ctx.releaseLock?.();
    mostra();
    el.hidden = false;
    setTimeout(() => (touch ? null : $('.next:not(:disabled)') ?? $('.x'))?.focus({ preventScroll: true }), 30);
  }

  function chiudi() {
    if (!aperto) return;
    aperto = false;
    el.hidden = true;
    ctx.interactions.suspended = sospeso;
    ctx.player?.clearInput?.();
    ctx.requestLock?.();                                     // dal clic o dal tasto: il browser lo permette
  }

  return { apri, chiudi, mostra, get aperto() { return aperto; } };
}
