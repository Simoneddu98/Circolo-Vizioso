import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idIdea, abbrevia, scegliIdee, disponi, semeDi, aCapo, MiPiace, piuVicino } from '../src/storia/bacheca-logica.js';
import { STORIA } from '../src/storia/contenuti.js';

const domande = STORIA.blackbox.domande;

test('impronta: stabile, diversa per domanda o testo', () => {
  assert.equal(idIdea('paura', 'ciao'), idIdea('paura', 'ciao'));
  assert.notEqual(idIdea('paura', 'ciao'), idIdea('sogno', 'ciao'));
  assert.notEqual(idIdea('paura', 'ciao'), idIdea('paura', 'ciao!'));
});

test('domanda abbreviata: taglio su uno spazio, con i puntini', () => {
  assert.equal(abbrevia('Corta?', 44), 'Corta?');
  const a = abbrevia('Cosa ti ha insegnato, nel mezzo, a lasciare andare?', 30);
  assert.ok(a.length <= 30 && a.endsWith('…'), a);
  assert.ok(!/\s…$/.test(a) && !/,…$/.test(a), a);
});

test('scelta: prima le tue (le più recenti), poi le altre, niente doppioni, al massimo max', () => {
  const locali = {
    paura: [{ testo: 'Io, di sicuro.', mio: true, quando: 200 }],
    sogno: [{ testo: 'L\'ho cambiato.', mio: true, quando: 300 }, { testo: 'Vecchia idea', mio: true, quando: 10 }],
  };
  const altre = [
    { domanda: 'paura', testo: 'Io, di sicuro.' },           // la mia, tornata dall'archivio: non due volte
    { domanda: 'casa', testo: 'Il silenzio comodo.' },
    { domanda: 'casa', testo: 'Il silenzio comodo.' },       // doppione nell'archivio
    { domanda: 'ricordo', testo: 'Noi, ogni volta che li raccontiamo.' },
    { domanda: 'boh', testo: 'Domanda che non esiste più' },
    { domanda: 'paura', testo: '   ' },
  ];
  const b = scegliIdee({ altre, locali, domande, max: 5, maxMie: 2 });
  assert.deepEqual(b.map((x) => [x.testo, x.mia]), [
    ['L\'ho cambiato.', true], ['Io, di sicuro.', true],
    ['Il silenzio comodo.', false], ['Noi, ogni volta che li raccontiamo.', false], ['Domanda che non esiste più', false],
  ]);
  assert.ok(b[0].breve.startsWith('Cosa è successo'));
  assert.equal(b[4].breve, '');
  // la mia idea più vecchia (oltre maxMie) non torna come "di altri"
  assert.ok(!scegliIdee({ altre: [{ domanda: 'sogno', testo: 'Vecchia idea' }], locali, domande, maxMie: 1 }).some((x) => x.testo === 'Vecchia idea'));
});

test('scelta: niente archivio e niente idee → bacheca vuota', () => {
  assert.deepEqual(scegliIdee({ domande }), []);
  assert.deepEqual(scegliIdee({ locali: { paura: 'rotto' }, altre: null ?? [], domande }), []);
});

test('disposizione: tutti dentro la bacheca, storti ma non troppo, ripetibile', () => {
  for (const n of [1, 2, 3, 5, 8, 12, 14]) {
    const p = disponi(n, { rapporto: 1.5, seme: 42 });
    assert.equal(p.length, n);
    for (const x of p) {
      assert.ok(Math.abs(x.rot) <= 0.11 + 1e-9);
      const ew = x.w * Math.abs(Math.cos(x.rot)) + (x.h / 1.5) * Math.abs(Math.sin(x.rot));
      const eh = x.h * Math.abs(Math.cos(x.rot)) + x.w * 1.5 * Math.abs(Math.sin(x.rot));
      assert.ok(x.x - ew / 2 >= 0 && x.x + ew / 2 <= 1, `n=${n} x`);
      assert.ok(x.y - eh / 2 >= 0 && x.y + eh / 2 <= 1, `n=${n} y`);
    }
    // i centri non si sovrappongono: due fogli non finiscono uno sull'altro
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const d = Math.hypot((p[i].x - p[j].x) * 1.5, p[i].y - p[j].y);
      assert.ok(d > p[i].h * 0.6, `n=${n} ${i}-${j}`);
    }
    assert.deepEqual(disponi(n, { seme: 42 }), disponi(n, { seme: 42 }));
  }
  assert.notDeepEqual(disponi(6, { seme: 1 }), disponi(6, { seme: 2 }));
  assert.deepEqual(disponi(0), []);
});

test('seme: dipende dalle idee, non dall\'ordine delle chiamate', () => {
  const a = [{ id: idIdea('a', '1') }, { id: idIdea('b', '2') }];
  assert.equal(semeDi(a), semeDi([...a]));
  assert.notEqual(semeDi(a), semeDi([a[1], a[0]]));
});

test('a capo: righe entro la larghezza, puntini se non ci sta, parole lunghissime spezzate', () => {
  const misura = (s) => s.length;                     // un carattere = 1
  assert.deepEqual(aCapo('uno due tre quattro', 7, misura), ['uno due', 'tre', 'quattro']);
  const r = aCapo('uno due tre quattro cinque sei', 7, misura, 2);
  assert.equal(r.length, 2);
  assert.ok(r[1].endsWith('…') && r[1].length <= 7, r[1]);
  assert.deepEqual(aCapo('abcdefghij', 4, misura), ['abcd', 'efgh', 'ij']);
  assert.deepEqual(aCapo('', 10, misura), []);
});

test('mi piace: uno per idea, si toglie, resta salvato', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const m = new MiPiace(storage);
  assert.equal(m.ha('x'), false);
  assert.equal(m.cambia('x'), true);
  assert.equal(m.cambia('y'), true);
  assert.equal(m.quanti, 2);
  assert.equal(new MiPiace(storage).ha('x'), true);    // ritrovato alla visita dopo
  assert.equal(m.cambia('x'), false);
  assert.equal(new MiPiace(storage).ha('x'), false);
  // salvataggio rovinato o assente: si parte da zero senza errori
  mem.set('circolo.bacheca.mipiace.v1', '{rotto');
  assert.equal(new MiPiace(storage).quanti, 0);
  assert.equal(new MiPiace(null).cambia('z'), true);
});

test('il bigliettino più vicino al punto guardato', () => {
  const p = disponi(6, { seme: 3 });
  for (let i = 0; i < p.length; i++) assert.equal(piuVicino(p, p[i].x, p[i].y), i);
  assert.equal(piuVicino([], 0.5, 0.5), -1);
});
