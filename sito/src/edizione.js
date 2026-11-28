// Edizione del gioco: decide la schermata iniziale (pulsanti e dove portano, `edizioni` in src/config.js).
// Nel repository vale null: in locale si vedono tutte le modalità (edizione "sviluppo") e si prova un'edizione con
// ?edizione=instagram o ?edizione=libero. scripts/build_site.sh riscrive questa riga in ogni cartella pubblicata
// (sito/ = instagram, sito-libero/ = libero): lì l'edizione è fissa e ?edizione= non conta.
export const EDIZIONE_BUILD = 'instagram';

const dalLink = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('edizione');
export const EDIZIONE = EDIZIONE_BUILD ?? dalLink ?? 'sviluppo';
