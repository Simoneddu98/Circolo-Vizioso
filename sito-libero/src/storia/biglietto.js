// "La storia": Cronico ti consegna il biglietto in mano. Quattro tempi:
//   avvicina  se sei lontano (il dialogo si apre anche a due metri) Cronico fa due passi verso di te
//   tendi  Cronico tende il braccio, il biglietto è sul suo palmo (segue l'osso della mano destra); la tua mano sale
//   vola   il biglietto passa dalla sua mano alla tua (stesso attacco della sigaretta, così non c'è salto)
//   leggi  lo tieni davanti agli occhi e si legge (solo il nome del circolo); poi la mano si abbassa e il biglietto va in tasca
// Senza mani in prima persona (hands.glb mancante) si salta tutto: finisce subito.
import * as THREE from 'three';
import { ArmIK } from '../ik.js';

const W = 0.1, H = 0.05, D = 0.002;                  // metri: un biglietto del cinema
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _r = new THREE.Quaternion(), _e = new THREE.Euler();
const Y = new THREE.Vector3(0, 1, 0);
const _ik = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const lisce = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };

function disegna(cfg) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 1024, 512);
  bg.addColorStop(0, '#2a0f3a'); bg.addColorStop(1, '#12071c');
  g.fillStyle = bg; g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = '#ffe100'; g.lineWidth = 8; g.setLineDash([26, 14]); g.strokeRect(22, 22, 980, 468); g.setLineDash([]);
  // strappo a destra
  g.strokeStyle = 'rgba(255,225,0,.55)'; g.lineWidth = 4; g.setLineDash([10, 12]); g.beginPath(); g.moveTo(790, 40); g.lineTo(790, 472); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#ffe100'; g.textBaseline = 'alphabetic';
  g.font = '600 46px Oswald, Impact, sans-serif'; g.fillText('INGRESSO', 64, 104);
  g.fillStyle = '#ff17e4'; g.font = '700 170px Oswald, Impact, sans-serif'; g.fillText('CIRCOLO', 60, 275);
  g.fillStyle = '#f4f2fa'; g.fillText('VIZIOSO', 60, 440);
  g.save(); g.translate(905, 256); g.rotate(-Math.PI / 2); g.fillStyle = '#ffe100'; g.font = '700 70px Oswald, Impact, sans-serif'; g.textAlign = 'center';
  g.fillText('INGRESSO', 0, 22); g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function creaMeshBiglietto(cfg) {
  const faccia = new THREE.MeshBasicMaterial({ map: disegna(cfg) });
  const dietro = new THREE.MeshBasicMaterial({ color: 0x241033 });
  const bordo = new THREE.MeshBasicMaterial({ color: 0xe9dcc0 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), [bordo, bordo, bordo, bordo, faccia, dietro]);
  m.frustumCulled = false;
  m.name = 'Biglietto';
  return m;
}

export class Consegna {
  constructor(ctx, cfg) {
    this.ctx = ctx;
    this.cfg = cfg;                                  // STORIA.consegna: tempi e posa
    this.fase = null;
    this.mesh = null;
  }

  get active() { return !!this.fase; }

  start(npc, bigl, onDone) {
    const ctx = this.ctx, C = this.cfg;
    if (!ctx.hands?.available || !npc) { onDone?.(); return; }
    this.cancel();
    this.npc = npc; this.onDone = onDone; this.t = 0;
    this.braccio = new ArmIK(npc, 'Right');
    this.mano = this.braccio.ok ? this.braccio.hand : null;
    // Asse del palmo misurato sui vertici della mano (STORIA.consegna.manoCronico.palmo), non ricavato dalla posa
    // dell'animazione con calibratePalm: quella sceglie tra ±X e ±Z secondo la clip del momento (idle, camminata,
    // parlato), così la mano girava di 90° o 180° e il biglietto finiva di taglio accanto alla mano o sotto il palmo.
    if (this.braccio.ok) this.braccio.palm = new THREE.Vector3(...C.manoCronico.palmo);
    this.mesh = creaMeshBiglietto(bigl);
    this.mesh.visible = false;                      // compare in mano quando lui è arrivato
    ctx.scene.add(this.mesh);
    this.fase = 'avvicina';
    this._passi(true);
  }

  // Cronico si ferma a C.distanza da te; se è già lì si parte subito col braccio
  _passi(inizio) {
    const npc = this.npc, p = this.ctx.player.position, u = npc.userData;
    const d = Math.hypot(p.x - npc.position.x, p.z - npc.position.z);
    if (inizio && d > this.cfg.distanza + 0.15 && u.walk_clip) {
      this.ctx.npcs.setLoop(npc, u.walk_clip, u.walk_speed ? this.cfg.passo / u.walk_speed : 1, 0.25);
      this.cammina = true;
      return;
    }
    if (this.cammina && u.idle_clip) this.ctx.npcs.setLoop(npc, u.stand_clip ?? u.idle_clip, 1, 0.3);
    this.cammina = false;
    if (this.cfg.clip) this.ctx.npcs.playOnce(npc, this.cfg.clip);
    this.ctx.hands.hold('Hand_Cigarette');          // la tua mano sale, ancora vuota
    this.mesh.visible = true;
    this.fase = 'tendi'; this.t = 0;
  }

  _avvicina(dt) {
    const npc = this.npc, q = npc.position, p = this.ctx.player.position, C = this.cfg;
    const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
    let a = Math.atan2(dx, dz) - npc.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a));
    npc.rotation.y += a * Math.min(1, dt * 8);
    if (!this.cammina || d <= C.distanza || this.t > 4) { this._passi(false); return; }
    const step = Math.min(d - C.distanza, C.passo * dt);
    q.x += (dx / d) * step; q.z += (dz / d) * step;
    this.ctx.collisions?.resolve(q, 0.2);
  }

  // Il braccio destro di Cronico si tende verso di te. w = 0: posa dell'animazione, 1: braccio teso. Si risolve sempre la
  // posa piena e poi ogni osso va dalla rotazione dell'animazione a quella dell'IK per w: così all'inizio e alla fine non c'è
  // lo scatto di un braccio già risolto dall'IK che torna di colpo all'animazione.
  _braccio(w) {
    const R = this.braccio, C = this.cfg;
    if (!R?.ok) return;
    if (w <= 0) { R.release(); return; }
    const npc = this.npc, p = this.ctx.player.position;
    npc.updateWorldMatrix(true, true);
    R.begin();
    const bones = [R.upper, R.fore, R.hand];
    const q = npc.getWorldQuaternion(new THREE.Quaternion());
    const right = new THREE.Vector3(-1, 0, 0).applyQuaternion(q);
    const S = R.upper.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(p.x - S.x, 0, p.z - S.z).normalize();
    const T = S.clone().addScaledVector(dir, C.braccio.avanti).addScaledVector(Y, -C.braccio.giu);
    const pole = new THREE.Vector3(0, -1, 0).addScaledVector(right, C.braccio.gomitoFuori);
    R.solveHinge(T, pole);
    // dita verso di te, un po' in giù; palmo in su, inclinato verso di te
    const dita = dir.clone().addScaledVector(Y, -C.braccio.ditaGiu);
    const palmo = Y.clone().addScaledVector(dir, C.braccio.palmoVersoTe);
    R.orientHand(dita, palmo, 1);
    if (w < 1) {
      bones.forEach((b, i) => _ik[i].copy(b.quaternion));
      bones.forEach((b, i) => b.quaternion.copy(R.anim[i]).slerp(_ik[i], w));
      R.upper.updateWorldMatrix(false, true);
    }
    R.end();
  }

  // posizione e orientamento nella mano di Cronico (o, senza osso, davanti al suo petto)
  _dallaMano(out) {
    const C = this.cfg;
    if (this.mano) this.mano.getWorldPosition(out);
    else this.npc.getWorldPosition(out).add(_s.set(0, 1.1, 0));
    out.addScaledVector(Y, C.alzaMano);
    return out;
  }

  // Il biglietto sul palmo di Cronico. pos e rot sono nel sistema del palmo (x di lato, y lungo le dita, z fuori dal palmo),
  // costruito sull'osso della mano con l'asse del palmo misurato sulla mesh: così il biglietto segue la mano qualunque sia
  // la posa. Senza osso: davanti al suo petto.
  _inManoDiCronico() {
    const C = this.cfg, m = this.mesh;
    if (!this.mano) { this._dallaMano(_p); m.position.copy(_p); m.quaternion.copy(this.ctx.camera.quaternion); m.scale.setScalar(C.ingrandisci); return; }
    const k = C.manoCronico;
    if (!this.qPalmo) {
      const n = new THREE.Vector3(...k.palmo).normalize();
      const lato = new THREE.Vector3().crossVectors(Y, n);
      this.qPalmo = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(lato, Y, n));
    }
    this.mano.getWorldQuaternion(_q).multiply(this.qPalmo);
    this.mano.getWorldPosition(m.position).add(_s.set(...k.pos).applyQuaternion(_q));
    m.quaternion.copy(_q).multiply(_r.setFromEuler(_e.set(...k.rot)));
    m.scale.setScalar(k.scala);
  }

  // Lo sguardo scende verso la mano di Cronico mentre te la porge (da vicino starebbe sotto l'inquadratura) e torna dritto
  // quando leggi: punta un punto tra la sua mano e il suo viso.
  _guarda(dt, suMano) {
    const ctx = this.ctx, pl = ctx.player, C = this.cfg;
    let want = C.sguardo.dritto;
    if (suMano && this.mano) {
      const eye = ctx.camera.getWorldPosition(_p);
      const h = this.mano.getWorldPosition(_s);
      const y = h.y + (this.braccio.upper.getWorldPosition(new THREE.Vector3()).y + 0.3 - h.y) * C.sguardo.versoViso;
      want = Math.atan2(y - eye.y, Math.hypot(h.x - eye.x, h.z - eye.z));
    }
    pl.pitch += (want - pl.pitch) * Math.min(1, dt * C.sguardo.velocita);
  }

  update(dt) {
    if (!this.fase) return;
    const ctx = this.ctx, C = this.cfg, cam = ctx.camera;
    this.t += dt;
    if (C.sguardo && this.fase !== 'fine') this._guarda(dt, this.fase === 'tendi' || this.fase === 'vola');
    if (this.fase === 'avvicina') {
      this._avvicina(dt);
    } else if (this.fase === 'tendi') {
      this._braccio(lisce(this.t / (C.tendi * 0.6)));
      this._inManoDiCronico();
      if (this.t >= C.tendi) {
        this.da = { pos: this.mesh.position.clone(), q: this.mesh.quaternion.clone() };
        this.fase = 'vola'; this.t = 0;
      }
    } else if (this.fase === 'vola') {
      this._braccio(1);
      const sock = ctx.hands.sockets.Socket_Cigarette;
      sock.getWorldQuaternion(_q);
      _p.set(...C.pos); sock.localToWorld(_p);          // il punto dove il biglietto starà nella tua mano
      const dest = new THREE.Quaternion().setFromEuler(new THREE.Euler(...C.rot)).premultiply(_q);
      const k = Math.min(1, this.t / C.vola), e = k * k * (3 - 2 * k);
      this.mesh.position.lerpVectors(this.da.pos, _p, e);
      this.mesh.position.y += Math.sin(k * Math.PI) * C.arco;
      this.mesh.quaternion.slerpQuaternions(this.da.q, dest, e);
      this.mesh.scale.setScalar(C.ingrandisci + (1 - C.ingrandisci) * e);
      if (k >= 1) {                                  // si aggancia alla tua mano
        sock.add(this.mesh);
        this.mesh.scale.setScalar(1);
        this.mesh.position.set(...C.pos);
        this.mesh.quaternion.setFromEuler(new THREE.Euler(...C.rot));
        this.fase = 'leggi'; this.t = 0;
        ctx.hands.moveTo(C.lettura.pose, C.lettura.durata);
      }
    } else if (this.fase === 'leggi') {
      this._braccio(1 - lisce(this.t / 0.5));                    // il braccio di Cronico torna giù
      if (this.t >= C.leggi) {
        this.fase = 'fine';
        ctx.hands.hide(() => this._chiudi());
      }
    }
  }

  _chiudi() {
    this.braccio?.release();
    this.cammina = false;
    this.mesh?.removeFromParent();
    this.mesh = null;
    this.fase = null;
    const f = this.onDone; this.onDone = null;
    f?.();
  }

  cancel() {
    if (!this.fase && !this.mesh) return;
    this.braccio?.release();
    if (this.cammina && this.npc?.userData.idle_clip) this.ctx.npcs.setLoop(this.npc, this.npc.userData.stand_clip ?? this.npc.userData.idle_clip, 1, 0.3);
    this.cammina = false;
    this.mesh?.removeFromParent();
    this.mesh = null;
    this.fase = null;
    this.onDone = null;
    this.ctx.hands?.hideNow();
  }
}
