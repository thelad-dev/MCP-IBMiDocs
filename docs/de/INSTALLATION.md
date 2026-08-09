Language: [English](../INSTALLATION.md) | **Deutsch**

# Installation und Betrieb

Praktische Anleitung zur Installation, Aktualisierung, Konfiguration und Entfernung von MCP IBM i Docs.

Erfordert Node.js 22 LTS oder 24 LTS (`^22.0.0 || ^24.0.0`); beide Linien werden in CI validiert.

## Dieser Fork vs. Upstream-npm

Dieser Checkout ist **https://github.com/thelad-dev/MCP-IBMiDocs**. Er ist nicht unter `@ckirsch94/ibmi-docs-mcp` auf der npm-Registry veröffentlicht. Dieser Name ist Upstream ([npm](https://www.npmjs.com/package/@ckirsch94/ibmi-docs-mcp) / [h0w4r/MCP-IBMiDocs](https://github.com/h0w4r/MCP-IBMiDocs)).

| Ziel | Befehl |
| --- | --- |
| **Diesen Fork** installieren | Klonen → `npm install` → `npm run build` → `npm link` (unten) |
| Nur **Upstream** | `npm install -g @ckirsch94/ibmi-docs-mcp@latest` |

Der `name` in `package.json` bleibt `@ckirsch94/ibmi-docs-mcp`, damit Merges von Upstream einfach bleiben. Nach `npm link` kommen die globalen Binaries aus diesem Working Tree.

## Diesen Fork aus dem Quellcode installieren

### PowerShell

```powershell
git clone https://github.com/thelad-dev/MCP-IBMiDocs.git $HOME\Workspaces\MCP-IBMiDocs
cd $HOME\Workspaces\MCP-IBMiDocs
npm install
npm run build
npm link
ibmi-docs --version
ibmi-docs doctor
ibmi-docs validate-pack
ibmi-docs assist "Erkläre CRTRPGMOD und wann es gegenüber CRTBNDRPG sinnvoll ist" --language RPGLE --ibmi-version 7.5
```

### Bash

```bash
git clone https://github.com/thelad-dev/MCP-IBMiDocs.git ~/Workspaces/MCP-IBMiDocs
cd ~/Workspaces/MCP-IBMiDocs
npm install
npm run build
npm link
ibmi-docs --version
ibmi-docs doctor
ibmi-docs validate-pack
ibmi-docs assist "Erkläre CRTRPGMOD und wann es gegenüber CRTBNDRPG sinnvoll ist" --language RPGLE --ibmi-version 7.5
```

`npm install` führt `postinstall` aus und bereitet lokale Assets vor:

- `ibmi-docs`: CLI für Diagnose, Suche und Validierung.
- `ibmi-docs-mcp`: MCP-Server über stdio.
- `~/.ibmi-docs/pack`: lokaler dokumentarischer Corpus mit `manifest.json`, `normalized/` und `ibmi-docs.sqlite`.

Während `postinstall` kommen Data Pack, E5-base-Bi-Encoder, query→corpus-Head und mMARCO-MiniLM-Reranker aus dem gebündelten Pack/Models oder von den URLs in `runtime-assets.json` (derzeit Upstream-Release-Assets). Heruntergeladene Assets werden per Größe und SHA-256 geprüft; danach laufen Abfragen lokal ohne Netzwerk.

Verifizierte Archive liegen unter `~/.ibmi-docs-mcp/downloads`. Für ein Corporate-Mirror `IBMI_DOCS_RUNTIME_ASSET_BASE_URL` setzen; für eine vorab bereitgestellte Cache `IBMI_DOCS_DOWNLOAD_CACHE`.

Die in der Entwicklung genutzte Question Bank wird weder installiert noch im Runtime abgefragt. Es wandern nur
die quantisierten ONNX-Gewichte aus dem Fine-Tuning und der offizielle dokumentarische Corpus.

Der öffentliche MCP-Server startet standardmäßig im Profil `agent`: Er exponiert einen Haupteingang
(`ibmi_docs_assist`) und verbirgt erweiterte oder Wartungs-Tools, damit der Agent nicht von internen
Abläufen abgelenkt wird. IBM-Docs-Synchronisation bleibt expliziter CLI-Betrieb oder ein Server mit erweitertem Profil und `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`.

## Upstream-npm-Paket (optional)

Nur wenn du absichtlich Upstream ohne die Änderungen dieses Forks willst:

```bash
npm install -g @ckirsch94/ibmi-docs-mcp@latest
```

### Bestimmte Upstream-Version installieren

```bash
npm view @ckirsch94/ibmi-docs-mcp versions
npm install -g @ckirsch94/ibmi-docs-mcp@<veröffentlichte-version>
```

## Codex konfigurieren

### Globale npm-Installation

### PowerShell

```powershell
(Get-Command ibmi-docs-mcp.cmd).Source
```

Beispiel für `C:\Users\<benutzer>\.codex\config.toml`:

```toml
[mcp_servers.ibmi-docs]
command = "C:/Users/<benutzer>/AppData/Roaming/npm/ibmi-docs-mcp.cmd"
args = []
startup_timeout_sec = 30.0
tool_timeout_sec = 120.0

[mcp_servers.ibmi-docs.env]
IBMI_DOCS_TOOL_PROFILE = "agent"
```

### Bash

```bash
command -v ibmi-docs-mcp
```

Diesen absoluten Pfad als `command` nutzen. `IBMI_DOCS_PACK_DIR` nicht setzen, außer für ein externes oder Corporate-Pack abweichend von `~/.ibmi-docs/pack`.

Alternativ TOML mit dem echten Serverpfad der aktuellen Installation erzeugen:

```bash
ibmi-docs codex-config
```

## CLI-Locale

Menschliche CLI- und `postinstall`-Meldungen unterstützen `en` (Standard) und `de`. Auflösungsreihenfolge:

1. `--locale en|de`
2. `IBMI_DOCS_LOCALE=en|de`
3. `locale` in `~/.ibmi-docs/config.json` (oder die Datei unter `IBMI_DOCS_CONFIG`)
4. `en`

```bash
ibmi-docs --locale de doctor
IBMI_DOCS_LOCALE=de ibmi-docs --help
```

MCP-Tool-Titel, -Beschreibungen und Schemas bleiben Englisch, damit Agenten einen stabilen Vertrag behalten. Mit `--locale de` antwortet CLI-`assist` auf Deutsch; IBM-i-Befehlsnamen und Message-IDs bleiben Englisch.

## MCP-Tool-Profile

`IBMI_DOCS_TOOL_PROFILE` steuert, welche Tools der Agent sieht:

| Profil | Empfohlene Nutzung | Sichtbare Tools |
| --- | --- | --- |
| `agent` | Endnutzer und generische Agenten. Standardwert. | Nur `ibmi_docs_assist`; liefert ausschließlich die finale Antwort. |
| `standard` | Agenten oder Clients mit spezialisierten dokumentarischen Tools. | `agent` + `resolve`, `answer`, `context`, `compile_guidance`, `explain_message`, `compare_versions`, `validate_code_context`. |
| `full` | Maintainer, Debugging semantischen Retrievals und manuelle Auditierung. | Alle dokumentarischen Lese-, Such-, Retrieval-, Report- und Trace-Tools. |
| `maintainer` | Wie `full`; für erweiterten Projektbetrieb reserviert. | Alle für Wartung verfügbaren Tools. |

Empfehlung: `agent` für den täglichen Gebrauch. Bei `full` sieht der Agent wieder Low-Level-Tools
wie `ibmi_docs_search`, `ibmi_docs_read` und `ibmi_docs_sections`; nützlich zum Debuggen, kann aber die Erfahrung für Agenten ohne MCP-Architektur-Kenntnis verschlechtern.

### Installation aus Quellcode

Bei Arbeit aus dem Repo kann ebenfalls ein TOML-Block erzeugt werden:

### PowerShell

```powershell
node dist/src/cli.js codex-config --pack $HOME\Workspaces\MCP-IBMiDocs\data\pack --server $HOME\Workspaces\MCP-IBMiDocs\dist\src\server.js --cwd $HOME\Workspaces\MCP-IBMiDocs
```

### Bash

```bash
node dist/src/cli.js codex-config --pack ~/Workspaces/MCP-IBMiDocs/data/pack --server ~/Workspaces/MCP-IBMiDocs/dist/src/server.js --cwd ~/Workspaces/MCP-IBMiDocs
```

## Aktualisieren

### Migration von 1.x auf 2.0

Die normale Tool `ibmi_docs_assist` behält ihren Namen; eine MCP-Konfiguration im Profil
`agent` braucht keine Änderung. Breaking Changes betreffen nur TypeScript-Integrationen, die
`CorpusRepository` importierten: `searchSmart()` durch `await search()` ersetzen und `assistSmart()` oder synchrone Stubs
durch `await assist()`. Die wirkungslosen Parameter `audience`, `includeExamples`,
`includeCompileCommands` und `strictCategory` wurden entfernt.

### Diesen Fork aktualisieren (verlinkter Checkout)

### PowerShell

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs --version
ibmi-docs doctor
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs --version
ibmi-docs doctor
```

`npm install` aktualisiert Abhängigkeiten und führt den Asset-Installer bei Bedarf erneut aus. Heruntergeladene Dateien werden bei passender Größe und SHA-256 wiederverwendet.

> `ibmi-docs --version` zeigt die CLI-Version. Zum Filtern der Dokumentation nach IBM-i-Release `--ibmi-version` oder `--release` nutzen, z. B. `ibmi-docs search "CRTRPGMOD" --ibmi-version 7.6`.

### Upstream-npm-Installation aktualisieren

```bash
npm outdated -g @ckirsch94/ibmi-docs-mcp
npm install -g @ckirsch94/ibmi-docs-mcp@latest
ibmi-docs --version
ibmi-docs doctor
```

### Entwicklung aus geklontem Repo

### PowerShell

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
git status --short
git pull --ff-only
npm ci
npm run build
npm run pack:validate
npm run smoke
node dist/src/cli.js doctor
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
git status --short
git pull --ff-only
npm ci
npm run build
npm run pack:validate
npm run smoke
node dist/src/cli.js doctor
```

Dieser Ablauf gilt nur für Mitwirkende aus Quellcode. Bei lokalen Änderungen vor `git pull` committen oder `git stash`.

### Externes Data Pack in anderem Ordner

### PowerShell

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from $HOME\Workspaces\MCP-IBMiDocs\dist\ibmi-docs-pack.tgz --out <pfad-des-genutzten-packs>
node dist/src/cli.js validate-pack --pack <pfad-des-genutzten-packs>
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from ~/Workspaces/MCP-IBMiDocs/dist/ibmi-docs-pack.tgz --out <pfad-des-genutzten-packs>
node dist/src/cli.js validate-pack --pack <pfad-des-genutzten-packs>
```

### Data Pack von autorisierter Corporate-URL

Die npm-Installation verwaltet automatisch das in `runtime-assets.json` deklarierte offizielle Asset. Für ein abweichendes Corporate-Pack kann eine autorisierte URL gesetzt werden:

Das Manifest kann unveränderliche Assets einer älteren Release wiederverwenden, wenn ihre Hashes mit der neuen Runtime kompatibel bleiben. `postinstall` validiert die heruntergeladene Datei, SQLite und den aggregierten Hash aller normalisierten Texte. Bei unvollständigem oder verändertem lokalem Pack wird es atomisch ersetzt statt beibehalten.

### PowerShell

```powershell
$env:IBMI_DOCS_PACK_LATEST_URL = 'https://dein-host/ibmi-docs-pack.tgz'
ibmi-docs pack update --out <pfad-des-genutzten-packs>
ibmi-docs pack verify --pack <pfad-des-genutzten-packs>
```

### Bash

```bash
export IBMI_DOCS_PACK_LATEST_URL='https://dein-host/ibmi-docs-pack.tgz'
ibmi-docs pack update --out <pfad-des-genutzten-packs>
ibmi-docs pack verify --pack <pfad-des-genutzten-packs>
```

Bei eigenen Snapshots der Organisation auch den lokalen Ablauf mit `pack archive` + `pack install --from` nutzen.

## Deinstallieren

### Dieser Fork (`npm link`)

1. Block `mcp_servers.ibmi-docs` aus dem MCP-Client entfernen.
2. Globale Binaries entlinken:

```bash
npm unlink -g @ckirsch94/ibmi-docs-mcp
```

3. Prüfen:

### PowerShell

```powershell
Get-Command ibmi-docs -ErrorAction SilentlyContinue
Get-Command ibmi-docs-mcp -ErrorAction SilentlyContinue
```

### Bash

```bash
command -v ibmi-docs || true
command -v ibmi-docs-mcp || true
```

Corpus, Modelle und heruntergeladene Archive bleiben erhalten, damit Offline-Daten beim Entfernen des Binaries nicht zerstört werden. Zum vollständigen Löschen:

### PowerShell

```powershell
Remove-Item -Recurse -Force "$HOME\.ibmi-docs", "$HOME\.ibmi-docs-mcp"
```

### Bash

```bash
rm -rf "$HOME/.ibmi-docs" "$HOME/.ibmi-docs-mcp"
```

### Externes Data Pack oder lokales Repo

Nur wenn nicht mehr benötigt:

### PowerShell

```powershell
Remove-Item -LiteralPath "$HOME\Workspaces\MCP-IBMiDocs" -Recurse -Force
```

### Bash

```bash
rm -rf ~/Workspaces/MCP-IBMiDocs
```

Data Pack nicht löschen, wenn es mit einer anderen Installation geteilt wird oder der Offline-Corpus erhalten bleiben soll.

## Entwicklung aus Quellcode

### PowerShell

```powershell
git clone https://github.com/thelad-dev/MCP-IBMiDocs.git $HOME\Workspaces\MCP-IBMiDocs
cd $HOME\Workspaces\MCP-IBMiDocs
npm ci
npm run build
npm run test
npm run pack:validate
npm run smoke
node dist/src/cli.js doctor
```

### Bash

```bash
git clone https://github.com/thelad-dev/MCP-IBMiDocs.git ~/Workspaces/MCP-IBMiDocs
cd ~/Workspaces/MCP-IBMiDocs
npm ci
npm run build
npm run test
npm run pack:validate
npm run smoke
node dist/src/cli.js doctor
```

## Corpus-Wartung

Diese Befehle gelten für Projekt-Maintainer oder fortgeschrittene Nutzer, die ein eigenes
Data Pack bauen. Sie gehören nicht zum normalen MCP-Agent-Workflow:

```bash
node dist/src/cli.js sync-ibm --out data/ibm-docs-cache
node dist/src/cli.js build-pack --input data --out data/pack
node dist/src/cli.js pack archive --pack data/pack --out dist/ibmi-docs-pack.tgz
```

Wenn Synchronisation wirklich als MCP-Tool exponiert werden soll, Server so starten:

### PowerShell

```powershell
$env:IBMI_DOCS_TOOL_PROFILE = 'full'
$env:IBMI_DOCS_ALLOW_NETWORK_SYNC = '1'
ibmi-docs-mcp
```

### Bash

```bash
export IBMI_DOCS_TOOL_PROFILE=full
export IBMI_DOCS_ALLOW_NETWORK_SYNC=1
ibmi-docs-mcp
```

Ohne beide Variablen existiert `ibmi_docs_sync` nicht für den Agent. Das verhindert, dass ein Client
eine Wartungsaktion mit normaler dokumentarischer Abfrage verwechselt.

## Nützliche Befehle

```bash
ibmi-docs doctor
ibmi-docs diagnostics
ibmi-docs assist "CLLE mit RTVJOBA und MONMSG korrigieren; Schritte und Validierung" --language CLLE --ibmi-version 7.5 --depth deep
ibmi-docs resolve "Erkläre SND-MSG mit %MSG und %TARGET" --language RPGLE --ibmi-version 7.6
ibmi-docs resolve "Diagnostiziere RNF5393 bei RPGLE-Compile" --language RPGLE
ibmi-docs resolve "Vergleiche CRTRPGMOD zwischen IBM i 7.3 und 7.6"
ibmi-docs search "DDS UNIQUE physical logical file" --category dds --limit 3
ibmi-docs report-query "SND-MSG Send a Message to the Joblog" --category ile-rpg --expected-title "SND-MSG" --out snd-msg-ranking.md
ibmi-docs validate-pack
```
