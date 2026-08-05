Language: [English](../RECIPES.md) | **Deutsch**

# Rezepte

Diese Rezepte nutzen den Vertrag eines normalen Agenten: eine Tool, `ibmi_docs_assist`, und
eine finale Antwort. Keine Kategorien wählen, IDs suchen oder Lesungen verketten nötig.

## 1. RNF-Meldung diagnostizieren

```json
{
  "question": "Diagnostiziere RNF5393 während des Compiles dieses RPGLE-Quelltexts und sag mir, was zu prüfen ist.",
  "language": "RPGLE",
  "code": "...zugehöriger Quelltext..."
}
```

Der MCP holt intern die passende Dokumentation. Fehlt ausreichende Unterstützung für diese Meldung, wird das direkt angegeben statt durch eine andere RNF ersetzt.

## 2. RPGLE oder SQLRPGLE kompilieren

```json
{
  "question": "Wie kompiliere ich diesen SQLRPGLE-Quelltext mit eingebettetem SQL und /COPY?",
  "language": "SQLRPGLE",
  "version": "7.5",
  "code": "...zugehöriger Quelltext..."
}
```

Nicht zuerst search, read oder sections aufrufen. `ibmi_docs_assist` führt Retrieval aus und
liefert die finale technische Orientierung.

## 3. Modernes RPG abfragen

```json
{
  "question": "Erkläre, wie man mit SND-MSG, %MSG und %TARGET eine Meldung ins Joblog sendet.",
  "language": "RPGLE",
  "version": "7.6"
}
```

Die öffentliche Antwort enthält keine Scores, Chunk-IDs, abgeleitete Queries oder den internen
Corpus-Durchlauf.

## 4. DDS erstellen

```json
{
  "question": "Entwirf eine DDS-PF mit zusammengesetztem Schlüssel und erkläre relevante Keywords.",
  "language": "DDS",
  "version": "7.4"
}
```

Einschränkungen oder fachliche Entscheidungen in `question` angeben; der MCP kann keine
Geschäftsregeln inferieren, die nicht in der Anfrage stehen.

## 5. IBM-i-Administration

```json
{
  "question": "Wie prüfe ich aktive Jobs und inspiziere dann das Joblog eines davon?",
  "version": "7.5"
}
```

Eigene Objekt-, Programm-, Bibliotheks- oder Tabellennamen können als
Kontext mitgesendet werden. Der Motor holt allgemein anwendbare Dokumentation, ohne dass diese Namen im Corpus existieren müssen.

## 6. Daten und Db2 for i

```json
{
  "question": "Welchen Db2-for-i-Datentyp nutze ich für eine reine Uhrzeit ohne Datum und wie wird er dargestellt?",
  "version": "7.5"
}
```

Ist verwandte Dokumentation nur in einem anderen Data-Pack-Release verfügbar, kann die Antwort
sie nutzen, muss aber das tatsächlich konsultierte Release angeben.

## Äquivalente CLI-Nutzung

```bash
ibmi-docs assist "What is the command used to invoke RLU?"
ibmi-docs assist "Wie kompiliere ich ein RPGLE-Modul?" --language RPGLE --ibmi-version 7.5
```

Die CLI druckt nur die finale Antwort. Interne Diagnose erscheint nur, wenn ein
Maintainer sie explizit anfordert:

```bash
ibmi-docs assist "Wie kompiliere ich ein RPGLE-Modul?" --language RPGLE --debug-json
```

## Debugging für Maintainer

Such-, Lese-, Ranking-, Qualitäts- und Trace-Tools sind erweiterten Profilen vorbehalten. Nicht für
täglichen Agent-Gebrauch aktivieren:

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

Um denselben Vertrag wie ein Endnutzer zu messen, MCP-Tests über `stdio` und das
Question-Bank-Gate nutzen. Keine internen `CorpusRepository`-Ergebnisse als Ersatz für einen
echten MCP-Aufruf verwenden.
