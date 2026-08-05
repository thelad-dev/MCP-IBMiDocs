Language: [English](../AGENT_WORKFLOWS.md) | **Deutsch**

# Agentischer Einsatz von IBM i Docs

## Hauptvertrag

Das Standard-MCP-Profil ist `agent` und exponiert eine einzige Tool:

| Tool | Verantwortung |
| --- | --- |
| `ibmi_docs_assist` | Vollständige IBM-i-Aufgabe entgegennehmen und ausschließlich die finale technische Antwort liefern. |

Der Agent muss die Retrieval-Architektur nicht kennen und Tools nicht manuell verketten.

```text
Mensch -> Agent -> ibmi_docs_assist -> finale Antwort
```

Intern kann der Server Embeddings, Multi-Perspektiven-Suchen, Reranking,
Lesen und Relevanzprüfungen ausführen. Keines dieser Details gehört zur normalen
öffentlichen Antwort.

## Was senden

`ibmi_docs_assist` akzeptiert ein kleines Schema:

- `question`: vollständige Aufgabe oder Frage.
- `code`: zugehöriger Quelltext, falls vorhanden.
- `language`: Sprache oder Technologie, wenn bekannt.
- `version`: bevorzugtes IBM-i-Release, falls zutreffend.

Konzeptionelles Beispiel:

```json
{
  "question": "Wie kompiliere ich ein RPGLE-Modul?",
  "language": "RPGLE",
  "version": "7.5"
}
```

## Was der Agent erhält

Die Tool liefert genau einen `content`-Block vom Typ Text:

```json
{
  "content": [
    {
      "type": "text",
      "text": "Create RPG Module (CRTRPGMOD) command"
    }
  ]
}
```

Kein `structuredContent`. Auch nicht exponiert:

- Corpus-Indizes;
- Embedding- oder Reranking-Scores;
- Dokument- oder Passagen-IDs;
- Retrieval-Pläne;
- abgeleitete Queries;
- interne Lesungen;
- Coverage oder Traces;
- Anweisungen, eine andere Tool aufzurufen.

Fehlt ausreichende dokumentarische Unterstützung, sagt die Antwort das direkt, statt
mit einem tangentialen Thema aufzufüllen.

## Aufgabenbeispiele

### RPGLE- oder SQLRPGLE-Entwicklung

Vollständige Aufgabe, vorhandenen Code und Release senden, wenn verfügbar. Der Agent kann
die dokumentarische Antwort als Basis zum Erstellen oder Korrigieren des Quelltexts nutzen.

### CLLE

Ziel und relevantes CL-Fragment angeben. Bei Fehlern Meldungs-ID und Kontext aus
Joblog oder Compile beifügen.

### DDS

Beschreiben, ob PF, LF, DSPF oder PRTF und welches Verhalten gewünscht ist. Keine
Corpus-Kategorie manuell wählen nötig.

### IBM-i-Administration

Operativen Bedarf in natürlicher Sprache formulieren: aktive Jobs, Joblogs, Locks, Objekte,
Member, Bibliotheken, Queues oder Subsysteme. Eigene Servernamen können als
Kontext dienen; der MCP holt die allgemein anwendbare Dokumentation.

### Versionen

Bei Anfrage für IBM i 7.6 und Dokumentation nur in einem anderen Corpus-Release kann die
Antwort diese nutzen, muss aber ausdrücklich angeben, welche Version zitiert wird.

## Erweiterte Profile

Die folgenden Profile sind Opt-in und für Operatoren, die den
Runtime inspizieren müssen:

- `standard`: High-Level-Aliases;
- `full`: Suche, Lesen, Abschnitte, Ranking, Qualität und Traces;
- `maintainer`: erweiterter Projektbetrieb.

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

Erweiterte Tools können strukturierte Daten liefern, weil ihr Ziel explizite Diagnose ist.
Das ändert nicht den sauberen Vertrag von `ibmi_docs_assist`.

## Synchronisation

`ibmi_docs_sync` ist Wartung. Sie erscheint nicht im Profil `agent` und wird nur registriert, wenn der
Operator ein erweitertes Profil zusammen mit `IBMI_DOCS_ALLOW_NETWORK_SYNC=1` aktiviert.

Niemals als Vorschritt für eine dokumentarische Nutzerabfrage verwenden.

## Lokale Traces

Telemetrie ist optional, lokal und standardmäßig deaktiviert:

### PowerShell

```powershell
$env:IBMI_DOCS_TRACE = '1'
$env:IBMI_DOCS_TRACE_FILE = '$HOME\Workspaces\MCP-IBMiDocs\data\ibmi-docs-trace.ndjson'
ibmi-docs trace-report --limit 30
```

### Bash

```bash
export IBMI_DOCS_TRACE=1
export IBMI_DOCS_TRACE_FILE="$HOME/MCP-IBMiDocs/data/ibmi-docs-trace.ndjson"
ibmi-docs trace-report --limit 30
```

Ein Maintainer kann damit schwierige Queries reproduzieren, ohne den Nutzer-Agent-Kontext zu belasten.

## Optionales Skill

Das Skill `skills/ibmi-docs/SKILL.de.md` hilft kompatiblen Clients bei der Entscheidung, wann der MCP
aufgerufen wird, ist aber keine Runtime-Voraussetzung. Autonomie und Ausgabevertrag liegen im Server.

## Checkliste

- Wurde im normalen Profil ausschließlich `ibmi_docs_assist` aufgerufen?
- Enthält die Anfrage die vollständige Aufgabe und verfügbaren Code?
- Enthält die Antwort genau einen Textblock?
- Kein internes JSON, Scores, IDs oder Pläne?
- Wird fehlende Unterstützung klar kommuniziert statt ein anderes Thema?
- Bei Nutzung eines anderen Releases: gibt die Antwort die Version an?
