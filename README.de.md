Language: [English](README.md) | **Deutsch**

# MCP IBM i Docs

> [!NOTE]
> **Repository:** [thelad-dev/MCP-IBMiDocs](https://github.com/thelad-dev/MCP-IBMiDocs)  
> Basiert auf [h0w4r/MCP-IBMiDocs](https://github.com/h0w4r/MCP-IBMiDocs), mit Englisch als Projektsprache, deutschem Docs-/CLI-Overlay und Installation aus diesem Checkout (nicht über die Upstream-npm-Registry).

<p align="center">
  <img src="docs/assets/mcp-ibmi-docs-linkedin.png" alt="MCP IBM i Docs – LLM und IBM-i-Dokumentation für Entwickler" width="100%">
</p>

Lokaler MCP-Server und CLI, damit LLM-Agenten **IBM-i-/AS400-Dokumentation** aus einem indexierten Corpus prüfen, bevor sie zu RPGLE, SQLRPGLE, CLLE, DDS, Befehlen, Meldungen und Db2 for i antworten.

Weniger „Ich glaube, es war so“, mehr „Ich habe es gegen indexierte IBM-i-Docs geprüft“.

## Was es kann

- Befehle wie `CRTRPGMOD`, `CRTSQLRPGI` oder `SND-MSG` erklären
- RPGLE, SQLRPGLE, CLLE oder DDS reviewen
- Dokumentierte Meldungen wie `RNF5393` diagnostizieren
- Docs über IBM i 7.3–7.6 vergleichen
- Kompakte Evidenz für Codex oder andere MCP-Clients liefern

**Kein RDi, kein Eclipse Help, keine lokalen RDi-Endpunkte** im Runtime. Der Corpus liegt in SQLite mit semantischen Vektoren. Standardprofil ist **agent-first**: der Agent sieht nur `ibmi_docs_assist` und bekommt die finale Antwort (keine Scores, IDs oder Retrieval-Pläne).

## Installation (dieses Repository)

Voraussetzung: **Node.js 22 oder 24 LTS** (in CI geprüft). Node 26 kann laufen, liegt aber außerhalb von `engines` und warnt oft mit `EBADENGINE`.

### PowerShell

```powershell
git clone https://github.com/thelad-dev/MCP-IBMiDocs.git $HOME\Workspaces\MCP-IBMiDocs
cd $HOME\Workspaces\MCP-IBMiDocs
npm install
npm run build
npm link
ibmi-docs --version
```

### Bash

```bash
git clone https://github.com/thelad-dev/MCP-IBMiDocs.git ~/Workspaces/MCP-IBMiDocs
cd ~/Workspaces/MCP-IBMiDocs
npm install
npm run build
npm link
ibmi-docs --version
```

Ablauf:

1. `npm install` — Abhängigkeiten + `postinstall` (Data Pack aus `data/pack`-Parts, Modelle unter `~/.ibmi-docs-mcp`)
2. `npm run build` — TypeScript nach `dist/`
3. `npm link` — `ibmi-docs` und `ibmi-docs-mcp` aus diesem Checkout auf den PATH

Wenn npm Install-Scripts blockiert (`allowScripts`), Natives freigeben und neu bauen, sonst schlägt `doctor` fehl:

```bash
npm install-scripts approve better-sqlite3 onnxruntime-node esbuild protobufjs sharp
npm rebuild better-sqlite3 onnxruntime-node
# oder: npm install --foreground-scripts
```

### Prüfen

```bash
ibmi-docs doctor
ibmi-docs assist "Erkläre CRTRPGMOD und wann es gegenüber CRTBNDRPG sinnvoll ist" --language RPGLE --ibmi-version 7.5
```

`doctor` sollte `"ok": true` und `No RDi, no Eclipse Help, no local RDi endpoint` melden (bzw. die deutsche Locale-Variante der Runtime-Policy).

**CLI-Sprache:** `--locale de` oder `IBMI_DOCS_LOCALE=de` (siehe [CLI-Locale](docs/de/INSTALLATION.md#cli-locale)).  
Ausführlich: [docs/de/INSTALLATION.md](docs/de/INSTALLATION.md).

### Aktualisieren

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs doctor
```

### Entfernen

```bash
npm unlink -g @ckirsch94/ibmi-docs-mcp   # nur npm-Paketname in package.json (Link-Name)
# optional lokale Daten:
rm -rf ~/.ibmi-docs ~/.ibmi-docs-mcp
```

(`@ckirsch94/ibmi-docs-mcp` ist nur der **npm-Paketname** für Merge-Kompatibilität. Dieses Repo wird unter diesem Namen nicht veröffentlicht.)

## Codex / MCP-Client

Nach `npm link` den Client auf das verlinkte Binary zeigen:

### PowerShell

```powershell
(Get-Command ibmi-docs-mcp.cmd).Source
```

### Bash

```bash
command -v ibmi-docs-mcp
```

Beispiel-`config.toml` (Pfad an `command -v` anpassen):

```toml
[mcp_servers.ibmi-docs]
command = "/home/<user>/.local/bin/ibmi-docs-mcp"
args = []
startup_timeout_sec = 30.0
tool_timeout_sec = 120.0

[mcp_servers.ibmi-docs.env]
IBMI_DOCS_TOOL_PROFILE = "agent"
```

Oder aus der aktuellen Installation erzeugen:

```bash
ibmi-docs codex-config
```

Optionales Skill: [skills/ibmi-docs/SKILL.de.md](skills/ibmi-docs/SKILL.de.md) (Englisch: [SKILL.md](skills/ibmi-docs/SKILL.md)).

## Nutzung

### Agent-Prompts

```text
Ich erstelle ein SQLRPGLE-Programm mit EXEC SQL und /COPY.
Prüfe die Compile-Anleitung gegen IBM i Docs, bevor du den Befehl vorschlägst.
```

```text
Ich habe RNF5393 in einem RPGLE-Listing. Erkläre es und gib eine Review-Checkliste.
```

### CLI

```bash
ibmi-docs assist "CLLE mit RTVJOBA und MONMSG korrigieren" --language CLLE --ibmi-version 7.5 --depth deep
ibmi-docs assist "Wie kompiliere ich SQLRPGLE mit EXEC SQL" --language SQLRPGLE --depth deep
ibmi-docs search "RNF5393" --category mensajes-rnf --limit 3
ibmi-docs doctor
```

`--version` ist die CLI-Version. IBM-i-Release filtern mit `--ibmi-version` / `--release`.

### Lokale Traces (optional)

Keine automatische Telemetrie. Bewusst auf der eigenen Maschine aktivieren:

### PowerShell

```powershell
$env:IBMI_DOCS_TRACE = '1'
$env:IBMI_DOCS_TRACE_FILE = "$HOME\Workspaces\MCP-IBMiDocs\data\trace-feedback.ndjson"
ibmi-docs search "DSPFD command" --category dds --limit 3
ibmi-docs trace-report --limit 20 --format markdown --out scope-feedback.md
```

### Bash

```bash
export IBMI_DOCS_TRACE=1
export IBMI_DOCS_TRACE_FILE="$HOME/Workspaces/MCP-IBMiDocs/data/trace-feedback.ndjson"
ibmi-docs search "DSPFD command" --category dds --limit 3
ibmi-docs trace-report --limit 20 --format markdown --out scope-feedback.md
```

## MCP-Tools

Standard: `IBMI_DOCS_TOOL_PROFILE=agent` → nur `ibmi_docs_assist`.

| Tool | Rolle |
| --- | --- |
| `ibmi_docs_assist` | Volle Aufgabe rein → finale technische Antwort raus |

Maintainer-/Debug-Profil:

```bash
export IBMI_DOCS_TOOL_PROFILE=full
ibmi-docs-mcp
```

Dann erscheinen u. a. `ibmi_docs_search`, `ibmi_docs_read`, `ibmi_docs_compare_versions`. Netz-Sync (`ibmi_docs_sync`) braucht `full`/`maintainer` **und** `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`.

## Stack (kurz)

- TypeScript-MCP über stdio + CLI `ibmi-docs`
- Neural Retrieval: E5-base-Embeddings, `query→corpus`-Head, mMARCO-MiniLM-Reranker (lokal)
- Data Pack: `data/pack` (Manifest, HTML/Text, SQLite + Vektoren; ~7k IBM-Docs-Themen)
- EN/DE: Docs unter `docs/` und `docs/de/`; CLI/`postinstall` über `locales/` (`--locale`, `IBMI_DOCS_LOCALE`)

Details: [ARCHITECTURE](docs/de/ARCHITECTURE.md) · [DATA_PACKS](docs/de/DATA_PACKS.md) · [AGENT_WORKFLOWS](docs/de/AGENT_WORKFLOWS.md) · [RECIPES](docs/de/RECIPES.md)

## Mitwirken

Nützliche PRs: schlechtes Ranking, Golden Cases, Docs, fehlende Kategorien, Rezepte.

```bash
cd ~/Workspaces/MCP-IBMiDocs
npm ci
npm run build
npm run test
npm run pack:validate
npm run smoke
```

Siehe [CONTRIBUTING.de.md](CONTRIBUTING.de.md).

## Bezug zu Upstream

Dieser Stand folgt [h0w4r/MCP-IBMiDocs](https://github.com/h0w4r/MCP-IBMiDocs). Der npm-`name` `@ckirsch94/ibmi-docs-mcp` bleibt für einfache Merges; **nicht** `npm install -g @ckirsch94/ibmi-docs-mcp` erwarten und diesen Fork bekommen. Issues/PRs für *diese* Linie: [thelad-dev/MCP-IBMiDocs](https://github.com/thelad-dev/MCP-IBMiDocs).

## Rechtliches

Community, inoffiziell. IBM, IBM i, AS/400, RDi und verwandte Namen sind Marken der jeweiligen Inhaber. Nicht mit IBM verbunden oder von IBM unterstützt. Siehe [NOTICE.de.md](NOTICE.de.md) und [LICENSE](LICENSE) (ISC).
