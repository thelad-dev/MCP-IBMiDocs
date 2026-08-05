Language: [English](SKILL.md) | **Deutsch**

# IBM i Docs MCP-Nutzungs-Skill

## Ziel

Nutze den MCP `ibmi-docs`, um IBM-i-Antworten gegen den lokalen dokumentarischen Corpus abzugleichen, bevor
geantwortet oder Code geändert wird. Der MCP ist für Agenten konzipiert: Im normalen Profil ist der Haupteingang
`ibmi_docs_assist`.

## Hauptregel

Bei jeder IBM-i-/AS400-Aufgabe zuerst `ibmi_docs_assist` mit der vollständigen Aufgabe aufrufen.

Falls vorhanden, einschließen:

- `question`: was der Nutzer erreichen will.
- `language`: `RPGLE`, `SQLRPGLE`, `CLLE`, `DDS`, `COBOL`, `Db2 for i` oder andere IBM-i-Technologie.
- `version`: Ziel-IBM-i-Release, wenn der Nutzer es angegeben hat.
- `code`: relevanter Quelltext für Review oder Korrektur.

## Sub-Tools nicht an den Nutzer delegieren

Direkt den einzigen Textblock von `ibmi_docs_assist` nutzen. Den Nutzer oder Agent nicht bitten, manuell
`ibmi_docs_read`, `ibmi_docs_sections` oder
`ibmi_docs_search` aufzurufen.

Low-Level-Tools sind nur für Audit oder Debugging, wenn der Operator ein erweitertes Profil aktiviert hat.

Das normale Profil exponiert kein JSON, Scores, IDs, Pläne, Coverage oder gelesene Dokumente. Diese Daten sind
Wartungs-Telemetrie und dürfen während einer Nutzeraufgabe nicht angefordert werden.

## Sync nicht zum Antworten nutzen

`ibmi_docs_sync` nicht aufrufen, um eine Nutzerabfrage zu lösen. Corpus synchronisieren oder neu bauen ist
Wartung, keine dokumentarische Abfrage. Fehlt die Tool, ist das korrekt.

## Empfohlene Muster

### RPGLE/SQLRPGLE erstellen oder korrigieren

`ibmi_docs_assist` aufrufen mit:

- `language`: `RPGLE` oder `SQLRPGLE`.
- `code`: Quelltext, falls vorhanden.

Anschließend die Ausgabe nutzen, um Quelltext, Compile-Befehle und Validierungs-Checkliste vorzuschlagen.

### CLLE erstellen oder korrigieren

`ibmi_docs_assist` aufrufen mit:

- `language`: `CLLE`.
- `code`: Quelltext, falls vorhanden.

In der Antwort Befehle, Parameter, `MONMSG`, Meldungen und vorgeschlagene Validierungen prüfen.

### DDS oder Bildschirm/Report entwerfen

`ibmi_docs_assist` mit `language: DDS` und vollständiger Aufgabe aufrufen. Die finale Antwort nutzen, um
Keywords, Satzebenen, Schlüssel, Indikatoren oder Einschränkungen nicht zu erfinden.

### Befehle, Jobs, Locks, Objekte oder Administration

`ibmi_docs_assist` mit dem vollständigen Befehl oder Bedarf aufrufen. Fragt der Nutzer „wie sehe ich
aktive Jobs“ oder „wie prüfe ich Locks“, liefert die Tool selbst die anwendbare dokumentarische Orientierung;
keinen zweiten Aufruf oder Retrieval-Metadaten anfordern.

Für IBM-i-Administration bekannte Befehle oder Konzepte in der Frage nennen, wenn verfügbar:
`WRKACTJOB`, `WRKOBJLCK`, `DSPJOB`, `WRKJOB`, Joblog, Objekt, Member, Bibliothek,
Subsystem/Job Queue. Der MCP expandiert diese Begriffe und holt prozedurale Themen, auch ohne perfekte kanonische Seite pro Befehl.

### RNF/CPF/MCH/SQL-Meldungen

`ibmi_docs_assist` mit exakter Meldung und allem verfügbaren Kontext aufrufen.

## Ausgabe nutzen

Die öffentliche Ausgabe ist bereits die finale Antwort. Fehlt ausreichend verwandte dokumentarische Evidenz,
keine Syntax oder Parameter erfinden; die Einschränkung mitteilen und nur mit anderer verifizierbarer Quelle fortfahren.
