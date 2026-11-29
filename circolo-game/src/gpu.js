// Preparazione per la scheda grafica dei pezzi che arrivano dopo l'avvio o che stanno nascosti (strada e macchina, sala del
// cinema, stanzetta, jukebox, cibo). Senza, tutto il lavoro cade nel primo fotogramma in cui si vedono: texture da mandare
// alla GPU con le mipmap e shader da compilare, in un colpo solo, e la pagina resta bloccata (sul telefono per secondi).
// Qui gli shader si compilano in parallelo (compileAsync: dove il browser lo permette non blocca la pagina) e le texture
// partono a gruppetti di pochi millisecondi, ridando la mano al browser tra un gruppo e l'altro.
// Stessa tecnica di prepareGPU() in main.js, per l'avvio.

export const pausa = () => new Promise((r) => setTimeout(r, 0));

// tutte le texture usate dai materiali sotto questi oggetti (anche nascosti)
export function textureDi(...roots) {
  const set = new Set();
  for (const root of roots) root?.traverse((o) => {
    for (const m of o.isMesh || o.isSprite || o.isPoints ? [].concat(o.material) : []) {
      for (const k in m) { const t = m[k]; if (t?.isTexture && t.image && !t.isRenderTargetTexture) set.add(t); }
    }
  });
  return set;
}

// opts.scene, opts.camera: cosa compilare (gli oggetti visibili della scena, in quel momento)
// opts.mostra: oggetti nascosti da rendere visibili solo per la chiamata di compilazione (si rimettono subito com'erano)
// opts.prima / opts.dopo: per cambiare e ripristinare altro attorno alla compilazione (per esempio la nebbia della strada)
// opts.roots: dove cercare le texture; opts.budget: millisecondi per gruppetto; opts.onProgress(0…1)
// opts.varianti: altre impostazioni con cui compilare gli stessi oggetti, come [{ prima, dopo }] (per esempio i piani di
//   taglio del portale: per three.js sono un'altra versione di ogni shader, che altrimenti si compila al primo disegno)
// opts.solo: compila solo questo oggetto (e i suoi figli, anche nascosti), con luci e nebbia di opts.scene
export async function preparaGPU(renderer, { scene, camera, solo = null, mostra = [], prima, dopo, varianti = [], roots = mostra, budget = 10, onProgress, attesaMax = 10000 } = {}) {
  // prima le texture, poi gli shader: una texture mandata subito dopo la compilazione aspetta che la scheda grafica finisca
  // di compilare (misurato: 130 ms per una texture che da sola ne costa 20)
  const list = [...textureDi(...roots)];
  for (let i = 0; i < list.length;) {
    const t0 = performance.now();
    while (i < list.length && performance.now() - t0 < budget) renderer.initTexture(list[i++]);
    onProgress?.(i / list.length);
    await pausa();
  }
  const compilati = [];
  if (scene && camera && renderer.compileAsync) {
    for (const v of [{}, ...varianti]) {
      const vis = mostra.filter(Boolean).map((o) => [o, o.visible]);
      for (const [o] of vis) o.visible = true;
      prima?.(); v.prima?.();
      // con `solo` three.js conta le luci della scena e quelle dell'oggetto: se l'oggetto è già nella scena le sue luci
      // risulterebbero doppie (e gli shader non combacerebbero con quelli del disegno vero). Lo si stacca per un istante
      const padre = solo?.parent;
      if (padre) padre.remove(solo);
      try { compilati.push((solo ? renderer.compileAsync(solo, camera, scene) : renderer.compileAsync(scene, camera)).catch(() => {})); } catch { /* vecchi browser: si compila al primo disegno */ }
      if (padre) padre.add(solo);
      v.dopo?.(); dopo?.();
      for (const [o, was] of vis) o.visible = was;
      await pausa();                                         // una variante alla volta, ridando la mano al browser
    }
  }
  const compiled = Promise.all(compilati);
  // shader: si aspetta, ma non per sempre (un driver che non risponde non deve bloccare il gioco)
  await Promise.race([compiled, new Promise((r) => setTimeout(r, attesaMax))]);
}
