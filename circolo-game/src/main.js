import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { CONFIG } from './config.js';
import { Player, yawTo } from './player.js';
import { CollisionWorld } from './collisions.js';
import { InteractionSystem, createPickupHandler } from './interactions.js';
import { createBarHandlers } from './drink.js';
import { createSmokeHandler } from './smoking.js';
import { Hands } from './hands.js';
import { MinigameManager } from './minigames/manager.js';
import { FoosballDemo } from './minigames/foosball/demo.js';
import { DialogueSystem } from './dialogue.js';
import { NpcRoutine } from './routine.js';
import './minigames/darts/view.js';
import './minigames/scopa/view.js';
import './minigames/pool/view.js';
import './minigames/foosball/view.js';
import './minigames/slots/view.js';
import './minigames/patata/view.js';
import { setupScreen, createLookHandler } from './tv.js';
import { NPCManager } from './npc.js';
import { UI } from './ui.js';
import { Progress } from './progress.js';
import { SmokeSystem } from './smoke.js';
import { Wallet } from './wallet.js';
import { BarOrder } from './bar.js';
import { CameraWork } from './camerawork.js';
import { isTouchDevice, TouchControls } from './touch.js';
import { Serata } from './serata/director.js';
import { Racconto } from './storia/racconto.js';
import { creaBacheca } from './storia/bacheca.js';
import { setupPorta } from './porta.js';
import { creaJukebox } from './jukebox.js';
import { preparaGPU } from './gpu.js';
import { Plus } from './plus.js';
import { creaPlusUI } from './plusui.js';
import { creaTastoAudio } from './audiosession.js';
import { aperto, legaProvaAlLogo, mostraEtichettaProva } from './accesso.js';

const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
const ui = new UI(CONFIG);
const plus = new Plus(CONFIG.plus);                       // giochi plus con codice
const plusUI = creaPlusUI(plus);
creaTastoAudio();
if (DEBUG) { window.__plus = plus; window.__plusUI = plusUI; }   // per le prove
const progress = new Progress(CONFIG, ui);
const wallet = new Wallet(CONFIG, () => broke());
const canvas = document.getElementById('scene');

// ------------------------------------------------------------------ renderer e scena

// telefono e tablet: controlli touch, niente pointer lock, rendering più leggero
const TOUCH = isTouchDevice();
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (TOUCH) {
  CONFIG.render.maxPixelRatio = CONFIG.touch.maxPixelRatio;
  CONFIG.render.shadowMapSize = CONFIG.touch.shadowMapSize;
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !TOUCH, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, CONFIG.render.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = CONFIG.render.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;       // PCFSoft è stato rimosso in r18x
renderer.shadowMap.autoUpdate = false;              // scena statica: l'ombra del biliardo si calcola una volta
renderer.info.autoReset = false;                    // due passate (scena + mani): le statistiche si azzerano a mano

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c0906);
const camera = new THREE.PerspectiveCamera(CONFIG.render.fov, window.innerWidth / window.innerHeight, CONFIG.render.near, CONFIG.render.far);
scene.add(camera);                                   // il bicchiere in mano è figlio della camera

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = CONFIG.render.environmentIntensity;
pmrem.dispose();

const collisions = new CollisionWorld(CONFIG);
const player = new Player(camera, CONFIG, collisions);

let state = 'loading';                               // loading | start | playing | paused
let dragMode = false;                                // ripiego se il browser rifiuta il pointer lock
let spawn = null;
let interactions, npcs, tv, smoke;

let minigames = null, foosDemo = null, dialogue = null, routines = [], barOrder = null, barHandlers = null, camerawork = null, serata = null, racconto = null;
const ctx = {
  plusUI,                                                  // il riquadro del codice dei giochi plus (anche dalla storia)
  config: CONFIG, scene, camera, player, ui, renderer, progress, wallet, occluders: [], requestLock: () => requestLock(),
  releaseLock: () => { if (document.pointerLockElement === canvas) document.exitPointerLock(); },
  pause: () => pause(),
  active: () => state === 'playing',
};

// ------------------------------------------------------------------ caricamento

function loadGLB(url, onProgress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);   // il glb è compresso con meshopt + WebP
  return new Promise((resolve, reject) => loader.load(url, resolve, onProgress, reject));
}

// Preparazione per la scheda grafica, prima che "Entra" si accenda. Senza, tutto il lavoro arrivava al primo fotogramma:
// ~60 texture da mandare alla GPU (con le mipmap), una trentina di shader da compilare e l'ombra da calcolare, in un colpo
// solo. La pagina restava bloccata per secondi (sul telefono di più) proprio quando compariva il pulsante.
// Qui gli shader si compilano in parallelo (compileAsync: dove il browser lo permette non blocca la pagina) mentre le
// texture partono a gruppetti, pochi millisecondi alla volta, ridando la mano al browser tra un gruppo e l'altro: la barra
// avanza e la pagina risponde. Alla fine un fotogramma di prova dietro la schermata iniziale calcola l'ombra e compila gli
// shader delle ombre, così il primo fotogramma vero è già leggero.
const LOAD_SHARE = 0.85;                                  // la barra: fino all'85% lo scaricamento, poi la preparazione
const yieldToBrowser = () => new Promise((r) => setTimeout(r, 0));
async function prepareGPU() {
  const label = 'Preparazione del circolo…';
  const textures = new Set();
  const collect = (root) => root?.traverse((o) => {
    for (const m of o.isMesh || o.isSprite || o.isPoints ? [].concat(o.material) : []) {
      for (const k in m) { const t = m[k]; if (t?.isTexture && t.image && !t.isRenderTargetTexture) textures.add(t); }
    }
  });
  collect(scene);
  collect(ctx.hands?.scene);
  // i pezzi dei minigiochi nascosti finché non si gioca (freccette, palle, stecca): visibili solo per la chiamata, così la
  // prima partita non scatta (three.js decide cosa compilare nel momento della chiamata)
  const daGioco = [];
  ctx.root?.traverse((o) => { if (o.userData.start_hidden && !o.userData.marker_plane) daGioco.push(o); });
  const nascosti = daGioco.map((o) => [o, o.visible]);
  for (const [o] of nascosti) o.visible = true;
  const compiled = Promise.all([
    renderer.compileAsync?.(scene, camera),
    ctx.hands?.scene && renderer.compileAsync?.(ctx.hands.scene, ctx.hands.camera ?? camera),
  ]).catch(() => {});
  for (const [o, v] of nascosti) o.visible = v;
  const list = [...textures];
  for (let i = 0; i < list.length;) {
    const t0 = performance.now();
    while (i < list.length && performance.now() - t0 < 12) renderer.initTexture(list[i++]);
    ui.setProgress(LOAD_SHARE + (1 - LOAD_SHARE) * 0.8 * (i / list.length), label);
    await yieldToBrowser();
  }
  // shader: si aspetta, ma non per sempre (un driver che non risponde non deve lasciare il pulsante spento)
  await Promise.race([compiled, new Promise((r) => setTimeout(r, 10000))]);
  // la sala del cinema e la stanzetta (nascoste e lontane): una alla volta, con le sue luci accese come quando ci si è
  // dentro. Tutta la scena, non solo la sala: con le luci della sala cambia il conto delle luci anche per il resto (per
  // esempio i personaggi, che three.js disegna anche da lontano), e si ricompilava tutto entrando (fino a 0,6 s fermi)
  for (const g of [racconto?.room?.group, racconto?.stanza?.group]) {
    if (g) await preparaGPU(renderer, { scene, camera, mostra: [g], roots: [], attesaMax: 5000 });
  }
  ui.setProgress(LOAD_SHARE + (1 - LOAD_SHARE) * 0.95, label);
  await yieldToBrowser();
  if (fitView()) draw();                                  // fotogramma di prova: ombra e shader delle ombre
}

// Un pezzo che non parte (per esempio un asset vecchio in cache) non deve bloccare tutto il gioco: si prosegue senza.
function optional(name, make) {
  try { return make(); } catch (err) { console.error(`[circolo] ${name} non disponibile`, err); return null; }
}

async function load() {
  if (TOUCH) ui.showTouchLegend(CONFIG.touch.legend, CONFIG.touch.rotate, IOS && !navigator.standalone ? CONFIG.touch.iosHome : null);
  let pMain = 0, pCol = 0;
  const progress = () => ui.setProgress(Math.min(1, pMain * 0.92 + pCol * 0.08) * LOAD_SHARE);
  const track = (set) => (e) => { if (e.lengthComputable && e.total) { set(e.loaded / e.total); progress(); } };

  const [gltf, colGltf, handsGltf] = await Promise.all([
    loadGLB(CONFIG.assets.scene, track((v) => { pMain = v; })),
    loadGLB(CONFIG.assets.collision, track((v) => { pCol = v; })).catch(() => null),
    loadGLB(CONFIG.assets.hands).catch(() => null),
  ]);
  ctx.hands = new Hands(handsGltf, CONFIG);
  const root = gltf.scene;
  scene.add(root);
  ctx.root = root;
  // piani e oggetti dei minigiochi che non si vedono in esplorazione
  root.traverse((o) => { if (o.userData.marker_plane || o.userData.start_hidden) o.visible = false; });
  // vetri "a trasmissione" (bottiglie, bicchieri): costringono three.js a disegnare tutta la scena due volte a ogni
  // fotogramma. Vetro trasparente normale: quasi uguale da vedere, metà del lavoro
  root.traverse((o) => {
    for (const m of o.isMesh ? [].concat(o.material) : []) {
      if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.opacity, 0.45); m.depthWrite = false; }
    }
  });
  root.updateMatrixWorld(true);

  setupLights(root);
  setupShadows(root);

  // spawn: posizione, direzione (il fronte degli oggetti è +Z locale glTF) e altezza occhi
  const sp = root.getObjectByName('SPAWN_Player');
  const pos = sp ? sp.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const fwd = new THREE.Vector3(0, 0, 1);
  if (sp) fwd.applyQuaternion(sp.getWorldQuaternion(new THREE.Quaternion()));
  spawn = { pos, yaw: Math.atan2(-fwd.x, -fwd.z), eye: sp?.userData.eye_height ?? CONFIG.player.eyeHeightFallback };

  // collisioni: circolo_collision.glb, altrimenti bounding box del glb principale
  if (colGltf) collisions.addFromCollisionScene(colGltf.scene);
  if (collisions.count === 0) collisions.addFromVisualScene(root);
  collisions.computeBounds(spawn.pos);

  // interazioni: i tipi base; altri moduli possono chiamare interactions.register() in qualsiasi momento
  interactions = new InteractionSystem(ctx);
  ctx.interactions = interactions;
  interactions.register('pickup', createPickupHandler());
  barHandlers = createBarHandlers();
  interactions.register('pickup_drink', barHandlers.drink);
  interactions.register('serve_drink', barHandlers.serve);
  ctx.smoking = createSmokeHandler();
  interactions.register('smoke', ctx.smoking);
  interactions.register('look', createLookHandler());
  interactions.scan(root);
  // i corpi animati non fanno da schermo: il raycast sulle mesh con scheletro costa troppo per ogni frame
  const isMarker = (o) => { for (let p = o; p; p = p.parent) if (p.userData.marker_plane || p.userData.start_hidden) return true; return false; };
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && !o.userData.interactionTarget && !isMarker(o)) ctx.occluders.push(o); });

  tv = await setupScreen(root, CONFIG);
  ctx.tv = tv;
  npcs = new NPCManager(root, gltf.animations, CONFIG, ui);
  ctx.npcs = npcs;
  minigames = new MinigameManager(ctx);
  ctx.minigames = minigames;
  dialogue = new DialogueSystem(ctx);
  ctx.dialogue = dialogue;
  barOrder = optional('bancone', () => new BarOrder(ctx, barHandlers.api));   // bancone: menu e versata di Nicola
  ctx.bar = barOrder;
  routines = optional('routine', () => npcs.npcs.filter((o) => CONFIG.routines?.[o.userData.routine])
    .map((o) => new NpcRoutine(ctx, o, CONFIG.routines[o.userData.routine]))) ?? [];
  ctx.routines = routines;
  ctx.collisions = collisions;                               // chi cammina non attraversa i mobili
  camerawork = optional('reflex', () => new CameraWork(ctx));   // Kappa e Zugo: foto e video con la reflex
  ctx.touch = TOUCH ? new TouchControls(ctx, { pause }) : null;
  ctx.camerawork = camerawork;
  if (CONFIG.minigames.games.foosball.demoInExploration) {
    foosDemo = new FoosballDemo(ctx);                // i due giocatori del circolo al biliardino
    foosDemo.rig.ball.visible = true;
  }
  ctx.porta = await setupPorta(ctx, CONFIG.assets.porta).catch((e) => { console.error('[circolo] porta', e); return null; });   // la porta di Door.blend
  ctx.makeCollisionWorld = () => new CollisionWorld(CONFIG);               // mondi di collisione in più (solo per il giocatore)
  serata = optional('serata', () => new Serata(ctx, tv));    // la serata a brani (modalità storia)
  ctx.serata = serata;
  // "La storia": prende il posto della serata se scelta. Si prepara solo se l'edizione ha il pulsante per entrarci
  const conRacconto = ui.el.enterButtons.some((b) => b.dataset.modo === 'racconto');
  racconto = serata && conRacconto && optional('storia', () => new Racconto(ctx, serata));
  ctx.bacheca = optional('bacheca', () => creaBacheca(ctx));   // la bacheca delle idee della scatola nera (muro sud)
  creaJukebox(ctx).then((j) => { ctx.jukebox = j; }).catch((e) => console.error('[circolo] jukebox', e));   // i due jukebox (dopo la scena)
  smoke = new SmokeSystem(root, CONFIG);
  player.spawn(spawn.pos, spawn.yaw, spawn.eye);
  renderer.shadowMap.needsUpdate = true;

  window.circolo = { register: (type, handler) => interactions.register(type, handler), scene, CONFIG };
  if (DEBUG) setupDebug(root);
  await prepareGPU();
  state = 'start';
  ui.ready();
  applicaAccesso();
  if (DEBUG) console.info(`[circolo] collisioni: ${collisions.count} rettangoli da ${collisions.source}; schermi: ${tv.source}; npc: ${npcs.npcs.length} (animati: ${npcs.animated}); mani: ${ctx.hands.available}; fumo: ${smoke.emitters.length}`);
}

function setupLights(root) {
  const lights = [];
  root.traverse((o) => { if (o.isLight) lights.push(o); });
  if (lights.length) {
    for (const l of lights) {
      l.intensity *= CONFIG.render.lightScale;
      for (const [prefix, k] of Object.entries(CONFIG.render.lightMultipliers)) if (l.name.startsWith(prefix)) l.intensity *= k;
      l.castShadow = false;
      if (l.isSpotLight && /Billiard/.test(l.name)) {
        l.castShadow = true;
        l.shadow.mapSize.set(CONFIG.render.shadowMapSize, CONFIG.render.shadowMapSize);
        l.shadow.bias = -0.0005;
        l.shadow.normalBias = 0.02;
        l.shadow.camera.near = 0.1;
        l.shadow.camera.far = 4;
      }
    }
  } else if (CONFIG.render.lightFallback) {
    // nessuna luce nel glb: plafoniere fredde + lampade calde
    for (const [x, z] of [[-2.6, -1.9], [-2.6, 1.9], [2.6, -1.9], [2.6, 1.9]]) {
      const l = new THREE.PointLight(0xe6f0ff, 16, 0, 2); l.position.set(x, 3.05, z); scene.add(l);
    }
    const spot = new THREE.SpotLight(0xffcc8a, 50, 0, 0.95, 0.4, 2);
    spot.position.set(0.8, 1.8, 1.2); spot.target.position.set(0.8, 0, 1.2);
    spot.castShadow = true;
    scene.add(spot, spot.target);
    for (const z of [0.3, -1.3]) { const l = new THREE.PointLight(0xffb870, 14, 0, 2); l.position.set(-5.2, 2.1, z); scene.add(l); }
  }
  scene.add(new THREE.HemisphereLight(0xffe2b0, 0x3a2012, CONFIG.render.hemisphereIntensity));
}

function setupShadows(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    let top = o;
    while (top.parent && top.parent !== root) top = top.parent;
    o.castShadow = CONFIG.render.shadowCasters.test(top.name);
    o.receiveShadow = /^(Floor|Pool_Table|Foosball_Table|Chair_Screen)/.test(top.name);
  });
}

// ------------------------------------------------------------------ stato di gioco

let lockFailures = 0;
async function requestLock() {
  if (dragMode || TOUCH || serata?.cursorFree) return;   // sul telefono si guarda trascinando; nei giochi della serata cursore libero
  try {
    if (!canvas.requestPointerLock) throw new DOMException('assente', 'NotSupportedError');
    await canvas.requestPointerLock();
    lockFailures = 0;
    ui.showLockHint(false);
  } catch (err) {
    // SecurityError = il browser chiede di attendere un attimo dopo Esc: basta un altro clic.
    // Altri errori (pagina in un iframe, browser senza pointer lock) o fallimenti ripetuti: si guarda trascinando.
    lockFailures++;
    // SecurityError / NotAllowedError: serve un clic dell'utente (per esempio dopo Esc o dopo un timer); basta cliccare.
    // Si passa al trascinamento solo se il pointer lock non esiste o continua a fallire anche dopo i clic.
    const needsClick = err?.name === 'SecurityError' || err?.name === 'NotAllowedError';
    if (!needsClick || lockFailures >= 4) {
      dragMode = true;
      ui.setLockHint(CONFIG.ui.dragHint);
    }
    ui.showLockHint(true);
  }
}

function enter(mode = 'storia') {
  if (state !== 'start') return;
  gameMode = serata ? mode : 'libero';
  if (mode === 'racconto') {
    if (racconto) { serata = racconto; ctx.serata = racconto; } else gameMode = 'libero';
  }
  ui.showStart(false);
  ui.showHUD(true);
  state = 'playing';
  player.enabled = true;
  wallet.show(true);
  // Android: schermo intero e orizzontale. Su iPhone/iPad no: Safari, a schermo intero, avvisa "Stai scrivendo in
  // modalità a tutto schermo?" appena la pagina riceve un tasto; lì lo schermo intero si ha aggiungendo il gioco alla Home
  // (manifest.webmanifest, display fullscreen).
  if (TOUCH && !IOS) {
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  }
  serata?.begin(gameMode);
  requestLock();
  wallet.checkBroke();                                   // rientro con le tasche già vuote
}
let gameMode = 'storia';

// Soldi finiti: si chiude quello che è aperto e si ricomincia la serata da capo (soldi, obiettivi, accoglienza)
function broke() {
  if (state !== 'playing' && state !== 'paused') return;
  if (minigames?.active || barOrder?.active || ctx.hands.active) { setTimeout(broke, 1000); return; }
  // Credito di Nicola (CONFIG.money.credito): niente fine della serata, qualcuno ti allunga dei soldi e si continua
  const cr = CONFIG.money.credito;
  if (cr?.importo) {
    if (dialogue?.active) { setTimeout(broke, 1000); return; }        // la battuta arriva a dialogo chiuso
    const [chi, testo] = cr.battute[Math.floor(Math.random() * cr.battute.length)];
    wallet.earn(cr.importo);
    ui.subtitle(chi, testo, 4, { now: true });
    return;
  }
  dialogue?.close();
  ctx.releaseLock();
  wallet.showBroke(() => {
    wallet.reset();
    progress.reset();
    dialogue.seen.clear();
    restart();
    serata?.begin(gameMode);
    requestLock();
  });
}

// PROVA (CONFIG.prova.attiva): nel menu di pausa, pulsanti per saltare ai giochi della modalità in corso
function provaMenu() {
  document.getElementById('prova')?.remove();
  if (!CONFIG.prova?.attiva || !serata?.story || !serata.provaPunti) return;
  const box = document.createElement('div');
  box.id = 'prova';
  box.innerHTML = '<p style="margin:14px 0 6px;font:600 13px var(--display);letter-spacing:.12em;text-transform:uppercase;color:#ffe100">Prova: salta a</p>';
  const row = document.createElement('div');
  Object.assign(row.style, { display: 'flex', flexWrap: 'wrap', gap: '6px' });
  for (const [goal, label] of serata.provaPunti) {
    const b = document.createElement('button');
    b.className = 'secondary';
    Object.assign(b.style, { padding: '6px 10px', fontSize: '13px' });
    b.textContent = label;
    b.addEventListener('click', () => { resume(); serata.jumpTo(goal); });
    row.append(b);
  }
  box.append(row);
  document.querySelector('#pause .box').append(box);
}

function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  player.clearInput();
  provaMenu();
  ui.showPause(true);
  serata?.onPause(true);
}

function resume() {
  if (state !== 'paused') return;
  ui.showPause(false);
  state = 'playing';
  serata?.onPause(false);
  requestLock();
}

function restart() {
  if (minigames.active) return;
  serata?.reset();
  interactions.reset();
  npcs.reset();
  ui.resetProgress();
  wallet.reset();
  player.spawn(spawn.pos, spawn.yaw, spawn.eye);
  if (state === 'paused') resume();
  if (serata?.story) serata.begin('storia');
}

// Contenuti ancora chiusi (data-accesso, per esempio "La serata"): il pulsante resta visibile ma spento, con la scritta
// Prossimamente (la prova lo riapre)
function applicaAccesso() {
  mostraEtichettaProva();
  for (const b of ui.el.enterButtons) {
    if (!b.dataset.accesso) continue;
    const ok = aperto(b.dataset.accesso);
    b.disabled = state !== 'start' || !ok;
    b.classList.toggle('chiuso', !ok);
    const small = b.querySelector('small');
    if (small) small.textContent = ok ? small.dataset.testo : 'Prossimamente';
  }
  plusUI?.aggiorna?.();
}
legaProvaAlLogo(document.getElementById('title'), () => { applicaAccesso(); provaMenu(); });
for (const b of ui.el.enterButtons) b.addEventListener('click', () => enter(b.dataset.modo));
ui.bindPause({
  onResume: resume, onRestart: restart,
  onSensitivity: (v) => { player.sensitivity = v; },
  onHeadBob: (v) => { player.headBob = v; },
  sensitivity: CONFIG.player.mouseSensitivity, headBob: CONFIG.player.headBob,
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (!dragMode) ui.showLockHint(!locked && state === 'playing');
  if (minigames?.active) { if (!locked) minigames.onPointerLockLost(); return; }
  if (dialogue?.active || barOrder?.active || serata?.cursorFree || document.getElementById('broke')) return;   // dialogo, bancone, serata: cursore libero
  if (!locked && state === 'playing' && !dragMode) pause();
});

document.addEventListener('mousemove', (e) => {
  if (state !== 'playing') return;
  if (minigames?.input('mousemove', e)) return;
  if (dialogue?.active || barOrder?.active || serata?.cursorFree) return;
  if (document.pointerLockElement === canvas) player.look(e.movementX, e.movementY);
  else if (dragMode && (e.buttons & 1)) player.look(e.movementX, e.movementY);
});

let dragStart = null;
canvas.addEventListener('mousedown', (e) => {
  if (dialogue?.active || barOrder?.active || document.getElementById('broke')) return;   // si sceglie con i pulsanti
  if (serata?.cursorFree) { if (state === 'playing' && e.button === 0) interactions.primary(); return; }   // clic sulla scena = un tiro
  if (state === 'playing' && minigames?.active) {
    if (minigames.game?.def.pointerLock !== false && document.pointerLockElement !== canvas && minigames.state === 'playing' && !minigames.paused) { requestLock(); return; }
    minigames.input('mousedown', e); return;
  }
  if (state !== 'playing' || e.button !== 0) return;
  if (dragMode) { dragStart = { x: e.clientX, y: e.clientY }; return; }   // in trascinamento: azione al rilascio
  if (document.pointerLockElement !== canvas) { requestLock(); return; }
  interactions.primary();
});
window.addEventListener('mouseup', (e) => { if (state === 'playing' && minigames?.active) minigames.input('mouseup', e); });
canvas.addEventListener('wheel', (e) => { if (state === 'playing' && minigames?.input('wheel', e)) e.preventDefault(); }, { passive: false });
canvas.addEventListener('contextmenu', (e) => { if (minigames?.active) e.preventDefault(); });
canvas.addEventListener('mouseup', (e) => {
  if (minigames?.active) return;
  if (!dragMode || !dragStart || e.button !== 0 || state !== 'playing') return;
  if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 6) interactions.primary();
  dragStart = null;
});

window.addEventListener('keydown', (e) => {
  if (e.target?.matches?.('textarea, input[type="text"]')) return;   // si sta scrivendo (la scatola nera della storia)
  if (state === 'playing' && minigames?.active) { if (minigames.input('keydown', e)) e.preventDefault(); return; }
  if (state === 'playing' && dialogue?.key(e)) { e.preventDefault(); return; }
  if (state === 'playing' && serata?.key(e)) { e.preventDefault(); return; }
  if (state === 'playing' && barOrder?.key(e)) { e.preventDefault(); return; }
  if (document.getElementById('broke')) return;
  if (state === 'playing') {
    if (player.onKey(e.code, true)) e.preventDefault();
    if (e.code === 'KeyE' && !e.repeat) interactions.interact();
    if (e.code === 'Escape' && dragMode) pause();
  }
});
window.addEventListener('keyup', (e) => {
  if (minigames?.active) { minigames.input('keyup', e); return; }
  player.onKey(e.code, false);
});
window.addEventListener('blur', () => player.clearInput());
// Misura della vista: si controlla a ogni fotogramma (costa niente). Sul telefono l'evento resize arriva spesso prima che la
// pagina abbia le misure nuove (rotazione, barra dell'indirizzo, browser interno di Instagram) e la scena restava stirata;
// con la pagina a misura zero (nascosta, in caricamento) le proporzioni diventavano NaN e il mirino provava tutti i triangoli
const view = { w: 0, h: 0, pr: 0 };
function fitView() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return false;
  const pr = Math.min(window.devicePixelRatio, CONFIG.render.maxPixelRatio) * quality.scale;
  if (w === view.w && h === view.h && pr === view.pr) return true;
  view.w = w; view.h = h; view.pr = pr;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  return true;
}

// Qualità adattiva: se i fotogrammi non stanno al passo si abbassa la risoluzione di rendering, e la si rialza quando c'è
// margine. Conta solo mentre si gioca e la pagina è visibile (caricamenti e menu non fanno testo).
// Appena entrati si misura più spesso (`finestraIniziale`) e si scende di quanto serve in un colpo solo (il costo va con i
// pixel, cioè con la scala al quadrato), non a gradini: su un telefono lento la scena diventava fluida solo dopo 8-10 secondi.
// La scala trovata si ricorda su questo dispositivo: alla visita dopo si parte già da lì (e si può sempre risalire).
const QKEY = 'circolo.qualita';
const quality = { scale: 1, acc: 0, frames: 0, good: 0, played: 0, cfg: CONFIG.render.adattiva };
try {
  const saved = Number(localStorage.getItem(QKEY));
  if (saved >= (quality.cfg?.minimo ?? 1) && saved < 1) quality.scale = saved;
} catch { /* senza localStorage si parte da 1 */ }
function adaptQuality(dt) {
  const q = quality, c = q.cfg;
  if (!c || state !== 'playing' || document.hidden || dt > 0.5) return;   // oltre mezzo secondo: scheda ripresa, non lentezza
  q.played += dt; q.acc += dt; q.frames++;
  if (q.acc < (q.played < c.inizio ? c.finestraIniziale : c.finestra)) return;
  const fps = q.frames / q.acc;
  q.acc = 0; q.frames = 0;
  const prima = q.scale;
  if (fps < c.fpsBasso && q.scale > c.minimo) {
    const serve = Math.sqrt(Math.max(fps, 1) / c.fpsAlto);           // quanto ridurre i pixel per arrivare a fpsAlto
    q.scale = Math.max(c.minimo, +(q.scale * Math.min(c.passoGiu, serve)).toFixed(3)); q.good = 0;
  } else if (fps > c.fpsAlto && q.scale < 1) {
    if (++q.good >= c.finestreBuone) { q.scale = Math.min(1, +(q.scale * c.passoSu).toFixed(3)); q.good = 0; }
  } else q.good = 0;
  if (q.scale !== prima) try { localStorage.setItem(QKEY, String(q.scale)); } catch { /* ok */ }
}

// ------------------------------------------------------------------ ciclo principale

const clock = { last: performance.now() };
const stats = { frames: 0, acc: 0, fps: 0, samples: [] };
const debugTasks = new Set();

function tick(dt) {
  if (state !== 'loading') {
    for (const task of debugTasks) task(dt);
    if (state === 'playing' && minigames.active) {
      minigames.update(dt);
      npcs.update(dt, player.position, false);
    } else if (state === 'playing' && (dialogue?.active || barOrder?.active || serata?.freeze)) {
      npcs.update(dt, player.position, false);        // si parla, si ordina o si gioca un brano: il giocatore resta fermo
      if (serata?.freeze) player.update(dt);          // (solo la camera: seduto o fermo, niente input)
    } else if (state === 'playing') {
      player.update(dt);
      npcs.update(dt, player.position);
    }
    ctx.porta?.update(dt);
    if (state === 'playing') { foosDemo?.update(dt); for (const r of routines) r.update(dt); barOrder?.update(dt); camerawork?.update(dt); serata?.update(dt); }   // dopo le animazioni: l'IK delle braccia le corregge
    ctx.touch?.update(state);
    ctx.hands.update(state === 'playing' ? dt : 0, camera);
    if (!minigames.active && !dialogue?.active && !barOrder?.active) interactions.update(dt);
    else ui.setPrompt(null);
    if (state !== 'playing') ui.setPrompt(null);
    tv.update(dt);
    smoke.update(dt);
  }
}

function draw() {
  renderer.info.reset();
  renderer.render(scene, camera);
  if (state !== 'loading') ctx.hands.render(renderer);   // mani sopra la scena, depth pulito
}

function frame(now) {
  const raw = (now - clock.last) / 1000;
  const dt = Math.min(raw, 0.1);
  clock.last = now;
  if (!fitView()) { requestAnimationFrame(frame); return; }   // vista a misura zero: si aspetta
  adaptQuality(raw);
  tick(dt);
  // con la schermata iniziale (nera, copre tutto) la scena non si disegna: la scheda grafica resta libera e il menu risponde
  if (state !== 'loading' && state !== 'start') draw();
  stats.frames++; stats.acc += dt;
  if (stats.acc >= 0.5) {
    stats.fps = stats.frames / stats.acc;
    stats.samples.push(stats.fps);
    if (stats.samples.length > 240) stats.samples.shift();
    stats.frames = 0; stats.acc = 0;
    if (DEBUG && state !== 'loading') {
      const p = player.position;
      ui.debugText(`FPS ${stats.fps.toFixed(0)}\nPos x ${p.x.toFixed(2)}  z ${p.z.toFixed(2)}\nYaw ${THREE.MathUtils.radToDeg(player.yaw).toFixed(0)}°\n` +
        `Draw call ${renderer.info.render.calls}  Tri ${renderer.info.render.triangles}\nCollisioni ${collisions.count}`);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ debug (?debug=1)

function setupDebug() {
  scene.add(collisions.debugLines());
  const until = (fn) => new Promise((resolve) => {
    const task = (dt) => { const r = fn(dt); if (r) { debugTasks.delete(task); resolve(r); } };
    debugTasks.add(task);
  });
  // API usata per i test automatici: muove il giocatore con lo stesso input della tastiera.
  Object.assign(window.circolo, {
    THREE, camera, player, collisions, ui, stats, renderer, hands: ctx.hands, get npcs() { return npcs; },
    get interactions() { return interactions; },
    state: () => state,
    enter: (mode = 'storia') => { dragMode = true; enter(mode); },
    get serata() { return serata; },
    face(x, z, y = null) {
      player.yaw = yawTo(player.position, { x, z });
      if (y !== null) player.pitch = Math.atan2(y - camera.position.y, Math.hypot(x - player.position.x, z - player.position.z));
    },
    walkTo(x, z, { run = false, timeout = 30 } = {}) {
      let t = 0, lastCheck = 0, lastPos = player.position.clone();
      player.input.run = run;
      return until((dt) => {
        t += dt;
        const d = Math.hypot(x - player.position.x, z - player.position.z);
        if (d < 0.12 || t > timeout || state !== 'playing') {
          player.clearInput();
          return { reached: d < 0.12, pos: [+player.position.x.toFixed(3), +player.position.z.toFixed(3)], t: +t.toFixed(2) };
        }
        if (t - lastCheck > 1.0) {
          if (player.position.distanceTo(lastPos) < 0.02) { player.clearInput(); return { reached: false, stuck: true, pos: [+player.position.x.toFixed(3), +player.position.z.toFixed(3)] }; }
          lastCheck = t; lastPos.copy(player.position);
        }
        player.yaw = yawTo(player.position, { x, z });
        player.input.f = true;
        return null;
      });
    },
    // Come walkTo ma a passo fisso 1/60 s in un ciclo sincrono: stesso codice di movimento e collisione,
    // indipendente dal frame rate (utile se la scheda è in background). onStep(pos) viene chiamato a ogni passo.
    walkToSim(x, z, { run = false, timeout = 30, onStep = null } = {}) {
      const dt = 1 / 60;
      let t = 0, stuckT = 0;
      const last = player.position.clone();
      player.input.run = run;
      while (t < timeout) {
        const d = Math.hypot(x - player.position.x, z - player.position.z);
        if (d < 0.12) break;
        player.yaw = yawTo(player.position, { x, z });
        player.input.f = true;
        player.update(dt);
        onStep?.(player.position);
        t += dt;
        if ((stuckT += dt) >= 1) {
          if (player.position.distanceTo(last) < 0.02) break;
          stuckT = 0; last.copy(player.position);
        }
      }
      player.clearInput();
      for (let i = 0; i < 30; i++) { player.update(dt); onStep?.(player.position); }   // lascia smaltire l'inerzia
      const d = Math.hypot(x - player.position.x, z - player.position.z);
      return { reached: d < 0.2, pos: [+player.position.x.toFixed(3), +player.position.z.toFixed(3)], t: +t.toFixed(2) };
    },
    hold(codes, seconds) {
      let t = 0;
      for (const c of codes) player.onKey(c, true);
      return until((dt) => {
        t += dt;
        if (t < seconds) return null;
        for (const c of codes) player.onKey(c, false);
        return { pos: [+player.position.x.toFixed(3), +player.position.z.toFixed(3)] };
      });
    },
    wait: (s) => { let t = 0; return until((dt) => ((t += dt) >= s ? true : null)); },
    prompt: () => (ui.el.prompt.hidden ? null : ui.el.promptText.textContent),
    pressE: () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e' })),
    click: () => interactions.primary(),
    pause, resume, restart, get minigames() { return minigames; },
    progress, unlockAll: () => progress.unlockAll(),
    get foosDemo() { return foosDemo; }, get dialogue() { return dialogue; }, get routines() { return routines; },
    get bar() { return barOrder; }, wallet, broke: () => broke(), get camerawork() { return camerawork; },
    // avanza la simulazione di s secondi a passo fisso e disegna un frame (test con la scheda in background)
    quality, adaptQuality, fitView,                     // qualità adattiva e misura della vista, per le prove
    advance(s, step = 1 / 60) { for (let t = 0; t < s; t += step) tick(step); draw(); return true; },
  });
}

load().catch((err) => {
  ui.loadError('Non è stato possibile caricare il circolo. Ricarica la pagina; se il problema continua, controlla che la cartella assets sia stata pubblicata.');
  throw err;
});
