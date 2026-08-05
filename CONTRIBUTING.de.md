Language: [English](CONTRIBUTING.md) | **Deutsch**

# Mitwirken an MCP IBM i Docs

Danke für die Mitarbeit. Dieses Projekt zielt auf einen nützlichen MCP für IBM-i-/AS400-Entwickler ohne Abhängigkeit von RDi, Eclipse Help oder lokalen Endpunkten.

## Empfohlener Ablauf

1. Branch von `main` erstellen.
2. Saubere Installation ausführen:
   ```bash
   npm ci
   npm run build
   npm test
   npm run smoke
   ```
3. Bei Änderungen an Ranking oder Retrieval `tests/fixtures/golden-queries.json` aktualisieren und Tests ergänzen.
4. Bei Änderungen an Ingestion oder Corpus neu bauen:
   ```bash
   npm run build:pack
   npm run pack:validate
   ```
5. Keine Secrets, lokalen Endpunkte oder Runtime-Abhängigkeiten zu RDi hinzufügen.

## Corpus-Regeln

- `data/rdi-export` ist interner Entwicklungs-Bootstrap.
- `data/pack` kann als anfänglicher Snapshot im Repository liegen; das npm-Paket enthält es nicht.
- Distributions-Data-Packs müssen als Release-Assets `.tgz` veröffentlicht werden.
- Pro Dokument kanonische URL, Quelle, Version, Kategorie und Hash beibehalten.

## Suchqualität

Jede Ranking-Verbesserung muss Golden-Queries schützen wie:

- `CRTRPGMOD`
- `RNF0004`
- `CLLE`
- `DDS PF physical file`
- `DDS UNIQUE physical logical file`
- `SQLRPGLE embedded SQL /COPY /INCLUDE`

## Rechtlicher Hinweis

Keine IBM-Logos nutzen oder offizielle Unterstützung suggerieren. `NOTICE.de.md` aktualisieren, wenn neue Quellen oder Data Packs hinzukommen.

## Corpus- und Ranking-Beiträge

Für dokumentarische Verbesserungen oder Retrieval-Anpassungen:

### PowerShell

```powershell
node dist/src/cli.js pack lint-contribution --input .\mi-corpus
npm run bench:golden
node dist/src/cli.js explain-ranking "SND-MSG Send a Message to the Joblog" --category ile-rpg
node dist/src/cli.js quality-report
```

### Bash

```bash
node dist/src/cli.js pack lint-contribution --input ./mi-corpus
npm run bench:golden
node dist/src/cli.js explain-ranking "SND-MSG Send a Message to the Joblog" --category ile-rpg
node dist/src/cli.js quality-report
```

Siehe auch [`docs/de/CORPUS_CONTRIBUTION.md`](docs/de/CORPUS_CONTRIBUTION.md) und [`docs/de/RECIPES.md`](docs/de/RECIPES.md).
