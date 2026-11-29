// I due jukebox del circolo (modelli Meshy, asset-props/jukebox/pack_jukebox.sh): uno accanto al maxischermo, l'altro
// accanto alla porta d'ingresso (CONFIG.jukebox). Si caricano dopo la scena, senza rallentare l'avvio, e fanno da ostacolo.
// Interazione: se il Jukebox plus del brano è sbloccato su questo dispositivo si gioca, altrimenti si apre il riquadro del
// codice. I brani veri non ci sono ancora (non depositati): il jukebox suona solo il gioco a ritmo con il metronomo.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { preparaGPU } from './gpu.js';

const carica = (url) => new Promise((res) =>
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(url, (g) => res(g.scene), undefined, (e) => { console.error('[circolo] jukebox', url, e); res(null); }));

export async function creaJukebox(ctx) {
  const cfg = ctx.config.jukebox;
  if (!cfg?.modelli?.length) return null;
  const P = ctx.plusUI;
  const sbloccato = () => !!P?.ha(cfg.lotto);

  ctx.interactions.register('jukebox', {
    label: () => (sbloccato() ? cfg.testi.suona : cfg.testi.chiuso),
    action: () => {
      ctx.releaseLock?.();
      ctx.player.clearInput?.();                            // niente passi rimasti premuti sotto il gioco
      if (sbloccato()) P.gioca(cfg.lotto);
      else P?.apri(cfg.testi.codice);
    },
  });

  const gruppi = [];
  for (const m of cfg.modelli) {
    const scena = await carica(m.url);
    if (!scena) continue;
    const g = new THREE.Group();
    g.name = m.nome;
    // altezza reale e base sul pavimento: il modello di Meshy è centrato sull'origine e alto ~1,9 unità
    const b0 = new THREE.Box3().setFromObject(scena);
    const s = m.altezza / (b0.max.y - b0.min.y);
    scena.scale.setScalar(s);
    scena.position.set(-(b0.min.x + b0.max.x) / 2 * s, -b0.min.y * s, -(b0.min.z + b0.max.z) / 2 * s);
    g.add(scena);
    // di fronte alla stanza (`verso` +1 = guarda verso +Z), con il retro a `stacco` metri dal muro
    g.rotation.y = (m.verso > 0 ? 0 : Math.PI) + (m.ruota ?? 0);
    const prof = (b0.max.z - b0.min.z) * s;
    g.position.set(m.x, 0, m.muro + m.verso * (prof / 2 + cfg.stacco));
    scena.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
    g.visible = false;                                      // compare quando la scheda grafica è pronta (sotto)
    ctx.scene.add(g);
    g.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(g);
    ctx.collisions?.boxes.push({ name: `COL_${m.nome}`, cx: (bb.min.x + bb.max.x) / 2, cz: (bb.min.z + bb.max.z) / 2, ux: 1, uz: 0, vx: 0, vz: 1,
      hx: (bb.max.x - bb.min.x) / 2, hz: (bb.max.z - bb.min.z) / 2, minY: 0, maxY: bb.max.y });
    ctx.interactions.addTarget(g, 'jukebox', { modello: m.nome });
    gruppi.push(g);
  }
  // texture a gruppetti e shader in parallelo, poi si mostrano: niente scatto quando arrivano
  await preparaGPU(ctx.renderer, { scene: ctx.scene, camera: ctx.camera, mostra: gruppi });
  for (const g of gruppi) g.visible = true;
  return { gruppi };
}
