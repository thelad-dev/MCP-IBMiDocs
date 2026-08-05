Language: [English](../DATA_PACKS.md) | **Deutsch**

# IBM i Docs Data Packs

Das Repo enthält `data/pack` für Entwicklung und lokalen Gebrauch. Die Installation **dieses Forks** aus dem Quellcode (`npm install` im Checkout) führt `postinstall` aus und setzt das in `runtime-assets.json` deklarierte kompatible `data/pack` zusammen oder lädt es herunter. Das Upstream-Registry-Paket `@ckirsch94/ibmi-docs-mcp` macht dasselbe nur für Upstream-Builds.

Das Entwicklungs-Repository kann `raw/` zur Nachverfolgbarkeit behalten. Das Runtime-Asset
lässt dieses Original-HTML weg, um den Download zu reduzieren: die installierte MCP-Instanz
arbeitet mit SQLite, `manifest.json` und `normalized/`-Text.

Für **diesen Fork** gilt: `git clone` → `npm install` → `npm run build` → `npm link` auf einer sauberen Maschine ohne RDi. Upstream-Ziel bleibt `npm install -g @ckirsch94/ibmi-docs-mcp@latest` ohne Klon. Externe Packs bleiben für Organisationen unterstützt, die eigene Corpus testen oder interne Snapshots verteilen wollen.

## Lokales Data-Pack-Archiv erstellen

```bash
npm run build:pack
npm run pack:validate
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
```

## Data Pack aus lokalem Archiv installieren

### PowerShell

```powershell
node dist/src/cli.js pack install --from .\dist\ibmi-docs-pack.tgz
```

### Bash

```bash
node dist/src/cli.js pack install --from ./dist/ibmi-docs-pack.tgz
```

Standardziel:

```text
~/.ibmi-docs/pack
```

Explizites Verzeichnis ist ebenfalls möglich:

### PowerShell

```powershell
node dist/src/cli.js pack install --from .\dist\ibmi-docs-pack.tgz --out $HOME\Workspaces\MCP-IBMiDocs\data\pack
```

### Bash

```bash
node dist/src/cli.js pack install --from ./dist/ibmi-docs-pack.tgz --out ~/Workspaces/MCP-IBMiDocs/data/pack
```

## Data Pack aus diesem Fork aktualisieren

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs doctor
ibmi-docs validate-pack
```

Dies aktualisiert die verlinkte Runtime und führt `postinstall` bei Bedarf erneut aus (Assets aus dem Runtime-Manifest oder Cache). Der Installer prüft SHA-256 und installiert lokal Data Pack, feinjustierten E5-Transformer,
neuronalen query→corpus-Head und Cross-Encoder-Reranker.

Nur Upstream (nicht dieser Fork): `npm install -g @ckirsch94/ibmi-docs-mcp@latest`.

## Data Pack aus geklontem Repo aktualisieren

Bei Nutzung des Repo-Packs (`~/Workspaces/MCP-IBMiDocs/data/pack`) reicht Repo-Update und Validierung:

### PowerShell

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
git pull --ff-only
npm install
npm run build
npm run pack:validate
node dist/src/cli.js doctor
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull --ff-only
npm install
npm run build
npm run pack:validate
node dist/src/cli.js doctor
```

Wenn das Pack in einen anderen Ordner kopiert wurde oder `IBMI_DOCS_PACK_DIR` gesetzt ist, lokales Archiv erneut auf diesen Pfad installieren:

### PowerShell

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from .\dist\ibmi-docs-pack.tgz --out <pfad-des-genutzten-packs>
node dist/src/cli.js validate-pack --pack <pfad-des-genutzten-packs>
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from ./dist/ibmi-docs-pack.tgz --out <pfad-des-genutzten-packs>
node dist/src/cli.js validate-pack --pack <pfad-des-genutzten-packs>
```

Kompatible unveränderliche Assets können einer älteren Server-Release gehören; ihre effektiven URLs und Hashes stehen in `runtime-assets.json`. Keine nicht autorisierten Mirrors nutzen, außer `IBMI_DOCS_RUNTIME_ASSET_BASE_URL` wird explizit kontrolliert.

## Runtime-Auflösung

Der Server sucht das Pack in dieser Reihenfolge:

1. `IBMI_DOCS_PACK_DIR`
2. `data/pack` relativ zum `cwd`
3. `~/.ibmi-docs/pack`
4. `data/pack` neben dem Server (nur Entwicklungs-Checkout)

## Integrität

```bash
node dist/src/cli.js validate-pack
node dist/src/cli.js doctor
```
