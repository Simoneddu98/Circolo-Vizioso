#!/bin/zsh
# Due siti statici pronti da pubblicare, dallo stesso codice (circolo-game/), che cambiano solo l'edizione
# (src/edizione.js, riscritto qui; cosa mostra ogni edizione: `edizioni` in src/config.js):
#   sito/         edizione "instagram": un solo pulsante "Entra", porta nella storia e riprende dal salvataggio
#   sito-libero/  edizione "libero": un solo pulsante "Entra", gioco libero con tutto sbloccato
# Su Vercel: un progetto per cartella. sito/ usa il vercel.json della radice del repository (outputDirectory = sito);
# sito-libero/ ha Root Directory = sito-libero e usa il suo vercel.json. Preset "Other", nessun comando di build.
# Le stesse cartelle finiscono in consegna/netlify-circolo e consegna/netlify-circolo-libero, da trascinare su
# https://app.netlify.com/drop. Per ogni cartella copia pagina, codice, asset compressi e three.js dal gioco, poi controlla
# che non manchi niente (tutti i file importati o caricati esistono, con maiuscole e minuscole esatte: Netlify le distingue).
# Uso: zsh scripts/build_site.sh
set -e
cd "$(dirname "$0")/.."

# build <cartella> <edizione> <copia per Netlify Drop>
build() {
  local OUT=$1 ED=$2 DROP=$3
  mkdir -p $OUT
  rsync -a --delete --exclude '.DS_Store' circolo-game/src/ $OUT/src/
  rsync -a --delete --exclude '.DS_Store' --exclude 'partita.mp4' circolo-game/assets/ $OUT/assets/
  rsync -a --delete --exclude '.DS_Store' circolo-game/vendor/ $OUT/vendor/
  cp circolo-game/index.html $OUT/index.html
  # l'edizione è fissa in questa cartella: si riscrive la riga di src/edizione.js e si controlla che sia cambiata
  sed -i '' "s/^export const EDIZIONE_BUILD = null;\$/export const EDIZIONE_BUILD = '$ED';/" $OUT/src/edizione.js
  grep -q "^export const EDIZIONE_BUILD = '$ED';\$" $OUT/src/edizione.js || { echo "edizione $ED non impostata in $OUT" >&2; exit 1; }
  touch $OUT/.nojekyll
  cat > $OUT/netlify.toml <<'TOML'
# Sito statico: nessun comando di build. Trascina questa cartella su https://app.netlify.com/drop
[build]
  publish = "."
  command = ""

# I glb hanno la versione nell'URL (?v=, src/version.js): si possono tenere in cache a lungo; il logo un giorno.
[[headers]]
  for = "/assets/*"
  [headers.values]
    Cache-Control = "public, max-age=86400"
[[headers]]
  for = "/assets/*.glb"
  [headers.values]
    Cache-Control = "public, max-age=31536000, immutable"

# Pagina e codice: sempre ricontrollati, così una nuova pubblicazione si vede subito
[[headers]]
  for = "/index.html"
  [headers.values]
    Cache-Control = "public, max-age=0, must-revalidate"
[[headers]]
  for = "/src/*"
  [headers.values]
    Cache-Control = "public, max-age=0, must-revalidate"

[[headers]]
  for = "/*.glb"
  [headers.values]
    Content-Type = "model/gltf-binary"
TOML
  # stesse intestazioni del vercel.json della radice (che pubblica sito/); qui la cartella è già la radice del progetto
  cat > $OUT/vercel.json <<'JSON'
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": null,
  "installCommand": "",
  "buildCommand": "",
  "cleanUrls": false,
  "headers": [
    { "source": "/assets/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=86400" }] },
    { "source": "/assets/(.*)\\.glb", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] },
    { "source": "/src/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=0, must-revalidate" }] },
    { "source": "/", "headers": [{ "key": "Cache-Control", "value": "public, max-age=0, must-revalidate" }] },
    { "source": "/(.*)\\.glb", "headers": [{ "key": "Content-Type", "value": "model/gltf-binary" }] }
  ]
}
JSON
  python3 scripts/check_site.py $OUT
  mkdir -p $DROP
  rsync -a --delete $OUT/ $DROP/
  du -sh $OUT
}

build sito instagram consegna/netlify-circolo
build sito-libero libero consegna/netlify-circolo-libero
