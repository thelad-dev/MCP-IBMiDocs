Language: [English](README.md) | **Deutsch**

# MCP IBM i Docs

> [!WARNING]
> **Release 2.0.1.** MCP IBM i Docs ist bereit für den Community-Einsatz, mit npm-Installation, CLI, MCP-Server und lokalem dokumentarischem Retrieval. Version 2 entfernt die internen synchronen/dekorativen APIs und nutzt einen einzigen asynchronen neuronalen Kern; Patch 2.0.1 stabilisiert das Multi-Evidenz-Retrieval plattformübergreifend. Es bleibt ein sich entwickelndes Open-Source-Projekt: Wenn du seltene Fälle, Corpus-Lücken oder verbesserungswürdige Antworten findest, öffne ein Issue oder PR.

<p align="center">
  <img src="docs/assets/mcp-ibmi-docs-linkedin.png" alt="MCP IBM i Docs – LLM und IBM-i-Dokumentation für Entwickler" width="100%">
</p>

Community-MCP, damit LLM-Agenten IBM-i-/AS400-Dokumentation aus einem lokalen Corpus abrufen, bevor sie zu RPGLE, SQLRPGLE, CLLE, DDS, Befehlen, Meldungen und Db2 for i antworten.

Die Idee ist einfach: weniger „Ich glaube, es war so“ und mehr „Ich habe es gegen indexierte IBM-i-Dokumentation geprüft“. Der AS/400 bringt genug Mystik mit; Halluzinationen mit Krawatte braucht niemand.

## Welches Problem es löst

Allgemeine LLMs erinnern sich an IBM i unregelmäßig: Sie vermischen Releases, Befehle, Compile-Parameter, RNF-Meldungen oder DDS-Details. Dieses MCP fügt eine lokale dokumentarische Evidenzschicht hinzu, damit der Agent vor der Hilfe suchen, lesen und zitieren kann.

Geeignet für:

- Erklärung von Befehlen wie `CRTRPGMOD`, `CRTSQLRPGI` oder `SND-MSG`;
- Review von RPGLE-, SQLRPGLE-, CLLE- oder DDS-Code;
- Diagnose dokumentierter Meldungen wie `RNF5393`;
- Vergleich der Dokumentation zwischen IBM i 7.3, 7.4, 7.5 und 7.6;
- Vorbereitung kompakten Kontexts für Codex oder andere MCP-Clients.

## Das Wichtigste in 30 Sekunden

- **RDi muss nicht installiert sein**, um den MCP zu nutzen.
- **Kein Eclipse Help im Runtime**.
- **Keine Abhängigkeit von lokalen RDi-Endpunkten** oder temporären Bootstrap-Services.
- Das npm-Paket installiert Server und CLI; während `postinstall` werden die **in `runtime-assets.json` deklarierten kompatiblen Assets** heruntergeladen, Integrität geprüft und Data Pack sowie Modelle lokal installiert.
- Der dokumentarische Corpus lebt in SQLite mit semantischen Vektoren (`chunk_vectors`) und wird ohne RDi aufgelöst.
- Das Standard-MCP-Profil ist **agent-first**: Der Agent sieht ausschließlich `ibmi_docs_assist`.
- `ibmi_docs_assist` liefert einen einzigen Block mit der finalen Antwort; kein JSON, Scores, IDs, Retrieval-Pläne oder interne Dokumente.
- Das Retrieval kombiniert ein mehrsprachiges E5-base mit 768 Dimensionen, einen neuronalen `query→corpus`-Head, trainiert gegen die 7.027 Dokumente des Packs, und einen Cross-Encoder mMARCO MiniLM.
  Alles arbeitet lokal; es gibt keine Legacy-Route per exakter Übereinstimmung.
- Erweiterte/Audit-Tools existieren, bleiben aber verborgen, bis ein explizites Profil aktiviert wird.
- Wartungs-Tools wie die Synchronisation mit öffentlichem IBM Docs **werden dem Agent im normalen Runtime nicht exponiert**.
- Das öffentliche Data Pack ist in diesem Repository unter `data/pack` versioniert und wird als Asset des jeweiligen Releases veröffentlicht.

## Schnellinstallation

Dieses Repository ist der **dtrywets-Fork** ([GitHub](https://github.com/dtrywets/MCP-IBMiDocs)). Es wird **nicht** als `@ckirsch94/ibmi-docs-mcp` auf npm veröffentlicht. Dieser Paketname ist Upstream; eine Registry-Installation liefert Upstream, nicht diesen Fork (kein EN/DE-i18n-Overlay).

Voraussetzung: Node.js 22 LTS oder 24 LTS. Beide Linien werden in CI validiert; Node.js 22 ist die konservative Option.

### 1. Diesen Fork aus dem Quellcode installieren

### PowerShell

```powershell
git clone https://github.com/dtrywets/MCP-IBMiDocs.git $HOME\Workspaces\MCP-IBMiDocs
cd $HOME\Workspaces\MCP-IBMiDocs
npm install
npm run build
npm link
ibmi-docs --version
```

### Bash

```bash
git clone https://github.com/dtrywets/MCP-IBMiDocs.git ~/Workspaces/MCP-IBMiDocs
cd ~/Workspaces/MCP-IBMiDocs
npm install
npm run build
npm link
ibmi-docs --version
```

`npm install` führt `postinstall` aus: Data Pack und neuronale Modelle werden lokal zusammengesetzt oder heruntergeladen (Release-Assets folgen den URLs in `runtime-assets.json`, sofern kein Mirror gesetzt ist). `npm link` stellt `ibmi-docs` / `ibmi-docs-mcp` global aus diesem Checkout bereit.

### 2. Prüfen, ob alles funktioniert

```bash
ibmi-docs doctor
ibmi-docs assist "Erkläre CRTRPGMOD und wann es gegenüber CRTBNDRPG sinnvoll ist" --language RPGLE --ibmi-version 7.5
```

Wenn `doctor` ein aufgelöstes Pack und „Ohne RDi, ohne Eclipse Help, ohne lokalen RDi-Endpunkt“ anzeigt, passt es.

CLI-UI-Sprache: `--locale de` oder `IBMI_DOCS_LOCALE=de` (siehe [Installation](docs/de/INSTALLATION.md#cli-locale)). Docs: [English](README.md).

Weitere Optionen: [Installation, Update und Deinstallation](docs/de/INSTALLATION.md).

### Aktualisieren oder entfernen (dieser Fork)

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs doctor

# Global verlinkte Binaries entfernen
npm unlink -g @ckirsch94/ibmi-docs-mcp

# Optional: auch Corpus, Modelle und verifizierte Downloads löschen
Remove-Item -Recurse -Force "$HOME\.ibmi-docs", "$HOME\.ibmi-docs-mcp"
```

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs doctor

# Global verlinkte Binaries entfernen
npm unlink -g @ckirsch94/ibmi-docs-mcp

# Optional: auch Corpus, Modelle und verifizierte Downloads löschen
rm -rf "$HOME/.ibmi-docs" "$HOME/.ibmi-docs-mcp"
```

Bei Nutzung eines externen Packs über `IBMI_DOCS_PACK_DIR` dieses separat aus einer vom Team autorisierten Quelle oder aus einem aus diesem Repository erzeugten `.tgz` aktualisieren.

### Upstream-npm (nicht dieser Fork)

Nur wenn du das **Upstream**-Paket ohne die Änderungen dieses Forks willst:

```bash
npm install -g @ckirsch94/ibmi-docs-mcp@latest
```

## Schnelle Codex-Konfiguration

Zuerst das globale Binary finden:

### PowerShell

```powershell
(Get-Command ibmi-docs-mcp.cmd).Source
```

### Bash

```bash
command -v ibmi-docs-mcp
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

`IBMI_DOCS_PACK_DIR` muss nicht gesetzt werden: `postinstall` legt das offizielle Pack in `~/.ibmi-docs/pack` ab. Nur bei einem Corporate- oder Experimental-Pack setzen.

Alternativ einen korrekten Block für die aktuelle Installation erzeugen, ohne anzunehmen, dass der MCP im Projektverzeichnis liegt, aus dem Codex gestartet wird:

```bash
ibmi-docs codex-config
```

Codex neu starten und testen:

```text
Nutze IBM i Docs, um CRTRPGMOD zu erklären und wann es gegenüber CRTBNDRPG sinnvoll ist.
```

### Optionales Skill für Codex

Der MCP funktioniert ohne Skill; das Repository enthält optional ein Skill unter `skills/ibmi-docs/SKILL.de.md`
für Clients mit Skill-Unterstützung. Es dient als Onboarding-Schicht: Der Agent erinnert sich, dass der Haupteingang `ibmi_docs_assist` ist, die vollständige Aufgabe/Code/Kontext übergeben werden müssen und keine Wartungs-Tools für Nutzerantworten genutzt werden sollen.

## Anwendungsbeispiele

### In einem MCP-Agent

```text
Ich erstelle ein SQLRPGLE-Programm mit EXEC SQL und /COPY.
Prüfe die Compile-Anleitung gegen IBM i Docs, bevor du den Befehl vorschlägst.
```

```text
Ich habe RNF5393 in einem RPGLE-Listing. Erkläre es und gib eine Review-Checkliste.
```

```text
Ich brauche eine DDS-PF mit eindeutigen Schlüsseln. Suche die DDS-PF- und UNIQUE-Dokumentation, bevor du den Quelltext erzeugst.
```

### Über die CLI

```bash
ibmi-docs assist "CLLE mit RTVJOBA und MONMSG korrigieren; Schritte und Validierung" --language CLLE --ibmi-version 7.5 --depth deep
ibmi-docs assist "Wie prüfe ich aktive Jobs und Locks auf ein Objekt oder Member? Nutze WRKACTJOB, WRKOBJLCK, DSPJOB und WRKJOB falls zutreffend" --language "IBM i administration" --depth deep
ibmi-docs assist "Wie kompiliere ich SQLRPGLE mit EXEC SQL" --language SQLRPGLE --depth deep
ibmi-docs assist "Erkläre SND-MSG, %MSG und %TARGET" --language RPGLE --depth deep
ibmi-docs search "RNF5393" --category mensajes-rnf --limit 3
ibmi-docs explain-ranking "SND-MSG Send a Message to the Joblog" --category ile-rpg --ibmi-version 7.5
ibmi-docs report-query "SND-MSG Send a Message to the Joblog" --category ile-rpg --expected-title "SND-MSG" --out snd-msg-ranking.md
ibmi-docs doctor
```

> CLI-Hinweis: `--version` ist reserviert für die Version von `ibmi-docs`. Zum Filtern nach IBM-i-Release `--ibmi-version` oder den Alias `--release` nutzen.

### Lokales Feedback zur Retrieval-Verbesserung

Wenn die angeforderte Version nicht genug Evidenz enthält, kann die Antwort Dokumentation aus einem anderen Release nutzen und das klar im Text angeben. Ranking-Details bleiben in optionalen lokalen Traces, nie in der normalen Agent-Antwort.

Das Projekt **sammelt keine Telemetrie automatisch**. Traces liegen auf der Maschine des Nutzers. Standardmäßig speichern sie einen gekürzten, pseudonymisierten SHA-256-Fingerprint, Länge und Metriken; keine Query oder kein Code. Der Fingerprint hilft beim Gruppieren von Wiederholungen, ist aber keine kryptografische Anonymisierung. Für eine sanitisierte Vorschau muss der Operator bewusst `IBMI_DOCS_TRACE_INCLUDE_QUERY=1` setzen; auch redigiert ist dieser Modus diagnostisch und kann sensiblen Kontext behalten.

### PowerShell

```powershell
$env:IBMI_DOCS_TRACE = '1'
$env:IBMI_DOCS_TRACE_FILE = '$HOME\Workspaces\MCP-IBMiDocs\data\trace-feedback.ndjson'

ibmi-docs search "DSPFD command" --category dds --limit 3
ibmi-docs trace-report --limit 20
ibmi-docs trace-report --limit 20 --format markdown --out scope-feedback.md
```

### Bash

```bash
export IBMI_DOCS_TRACE=1
export IBMI_DOCS_TRACE_FILE="$HOME/MCP-IBMiDocs/data/trace-feedback.ndjson"

ibmi-docs search "DSPFD command" --category dds --limit 3
ibmi-docs trace-report --limit 20
ibmi-docs trace-report --limit 20 --format markdown --out scope-feedback.md
```

Der Report dient für reproduzierbare Issues zu schwierigen Queries. Diese Fälle treiben echte Verbesserungen am Corpus, Evaluation, Embeddings oder Fine-Tuning an; keine manuellen Aliases oder Regeln.

## MCP-Tools

### Empfohlenes Profil für Agenten

Standardmäßig startet der Server mit `IBMI_DOCS_TOOL_PROFILE=agent`. In diesem Modus muss der Agent nicht zwischen zwanzig Tools wählen: Er sieht einen universellen Eingang.

| Standardmäßig sichtbare Tool | Zweck |
| --- | --- |
| `ibmi_docs_assist` | Nimmt die vollständige Aufgabe entgegen und liefert ausschließlich die finale technische Antwort. Retrieval, Lesen, Reranking und Relevanzprüfung bleiben intern. |

Praktische Regel für Agenten: `ibmi_docs_assist` mit vollständiger Aufgabe, Code falls vorhanden, Sprache und Version nutzen. Die normale Antwort enthält keine dokumentarische Telemetrie. Für Index- oder Diagnose-Inspektion muss ein Maintainer bewusst ein erweitertes Profil aktivieren.

### Erweiterte Profile

Als Maintainer, Corpus-Auditor oder beim Debuggen semantischen Retrievals kann der Server so gestartet werden:

### PowerShell

```powershell
$env:IBMI_DOCS_TOOL_PROFILE = 'full'
ibmi-docs-mcp
```

### Bash

```bash
export IBMI_DOCS_TOOL_PROFILE=full
ibmi-docs-mcp
```

In `standard` oder `full` erscheinen Tools wie:

| Erweiterte Tool | Verwendung |
| --- | --- |
| `ibmi_docs_resolve` | Kompatibilität: leitet zum gleichen neuronalen Orchestrator wie `ibmi_docs_assist`. |
| `ibmi_docs_answer` | Kompatibilität: eigenständige Antwort über `ibmi_docs_assist`. |
| `ibmi_docs_context` | Kompatibilität: eigenständiger Kontext über `ibmi_docs_assist`. |
| `ibmi_docs_compile_guidance` | Kompatibilität: dokumentarische Compile-Anleitung über `ibmi_docs_assist`. |
| `ibmi_docs_explain_message` | Kompatibilität: Diagnose über `ibmi_docs_assist`. |
| `ibmi_docs_compare_versions` | Vergleich zwischen IBM-i-Releases bei manueller Auditierung. |
| `ibmi_docs_search` / `ibmi_docs_read` / `ibmi_docs_sections` | Low-Level für manuelle Exploration, Audit oder Debugging semantischen Retrievals. |

Hinweis für Operatoren: `ibmi_docs_sync` gehört nicht zum öffentlichen MCP-Set. Registriert wird sie nur bei Start mit `IBMI_DOCS_TOOL_PROFILE=full` oder `maintainer` **und zusätzlich** `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`; für Endnutzer und normale Agenten erscheint sie nicht als aufrufbare Tool. Der empfohlene Corpus-Wartungsfluss liegt in der CLI (`sync-ibm`, `build-pack`, `pack archive/install`) und darf nicht mit dokumentarischer Abfrage im Runtime verwechselt werden.

## Was das Projekt enthält

- TypeScript-MCP-Server über stdio.
- CLI `ibmi-docs`.
- One-Shot-Tool `ibmi_docs_assist` mit kompakter öffentlicher Antwort und internem mehrstufigem neuronalem Motor.
- Residualer neuronaler `query→corpus`-Head, der echte Dokumente ohne Aliases,
  Regex, Intent-Kategorien oder hardcodierte Begriffe im Runtime navigiert.
- Mehrsprachiger Cross-Encoder-Reranker, um thematische Treffer zu reduzieren, die die Frage nicht wirklich beantworten.
- Verbessertes Retrieval für Admin-Befehle ohne eigene kanonische IBM-Docs-/RDi-Seite, wie `WRKACTJOB`, `WRKOBJLCK`, `DSPJOB` und `WRKJOB`.
- Lokaler versionierter Corpus als Data Pack (`manifest.json`, `raw/`, `normalized/`, `ibmi-docs.sqlite`).
- Lokaler semantischer Vektorindex in SQLite für Befehle, Meldungen, DDS, SQLRPGLE, CLLE und RPGLE.
- Version-aware semantisches Retrieval mit Guardrails, damit bei Suche nach Befehlen, Opcodes, BIFs oder Meldungen keine irrelevante Evidenz zitiert wird.
- Dokumentklassifikation (`topic`, `reference`, `index`, `landing`, `stub`), kanonische Schlüssel, strukturelle Abschnitte und reproduzierbare semantische Retrieval-Reports.
- Golden-Tests dokumentarischen Retrievals und erweiterter Benchmark.
- CI-Workflows für Build, Tests, Smoke, Pack-Validierung und Anti-RDi-Abhängigkeitsprüfung.

## Data Pack und Quellen

Das Data Pack kombiniert:

- anfänglichen Export aus lokaler RDi-Hilfe, nur als Entwicklungs-Bootstrap;
- öffentliches IBM Docs für IBM i 7.3, 7.4, 7.5 und 7.6.

Ergänzende öffentliche IBM-Quellen:

- <https://www.ibm.com/docs/en/i/7.6.0>
- <https://www.ibm.com/docs/en/i/7.5.0>
- <https://www.ibm.com/docs/en/i/7.4.0>
- <https://www.ibm.com/docs/en/i/7.3.0>

Corpus-Details: [docs/de/DATA_PACKS.md](docs/de/DATA_PACKS.md).

## Mitwirken

Die nützlichsten Beiträge sind meist klein und nachprüfbar:

- eine schlecht rankende Query;
- ein neuer Golden-Fall;
- README-/Docs-Verbesserung;
- fehlende dokumentarische Kategorie;
- ein Rezept für RPGLE, SQLRPGLE, CLLE, DDS oder Db2 for i.

Für technische Änderungen:

```bash
npm ci
npm run build
npm run test
npm run pack:validate
npm run smoke
```

Nützliche Anleitungen:

- [Agent-Workflows](docs/de/AGENT_WORKFLOWS.md)
- [Rezepte](docs/de/RECIPES.md)
- [Architektur](docs/de/ARCHITECTURE.md)
- [Corpus-Beiträge](docs/de/CORPUS_CONTRIBUTION.md)

## Distribution

- Dieser Fork (Quelle für EN/DE-i18n): <https://github.com/dtrywets/MCP-IBMiDocs>
- Upstream-GitHub: <https://github.com/h0w4r/MCP-IBMiDocs>
- Upstream-npm (nicht dieser Fork): <https://www.npmjs.com/package/@ckirsch94/ibmi-docs-mcp>

Diesen Fork aus dem Quellcode installieren (`npm install` + `npm run build` + `npm link`). Der Paketname bleibt `@ckirsch94/ibmi-docs-mcp`, damit Upstream-Merges einfach bleiben; das Registry-Paket ist weiterhin Upstream, bis du einen Fork-Build selbst publishst. `postinstall` lädt die in `runtime-assets.json` deklarierten Assets, prüft Größe und SHA-256 und cached sie lokal.

## Rechtlicher Hinweis und Marken

Dieses Projekt ist community-basiert und inoffiziell. IBM, IBM i, AS/400, Rational Developer for i, RDi und verwandte Namen sind Marken oder Bezeichnungen von IBM bzw. deren Rechteinhabern.

Das Projekt ist nicht mit IBM verbunden, gesponsert oder unterstützt. Dokumentarischer Inhalt dient Interoperabilität, technischer Referenz, Forschung, Lernen und Entwicklungsunterstützung. Rechteinhaber, die Anpassung oder Entfernung von Material wünschen, können ein Issue zur Prüfung öffnen.

## Lizenz

ISC. Siehe [LICENSE](LICENSE).
