# Contributing to MCP IBM i Docs

Language: **English** | [Deutsch](CONTRIBUTING.de.md)

Thank you for contributing. This project aims to provide a useful MCP for IBM i/AS400 developers without depending on RDi, Eclipse Help, or local endpoints.

## Recommended workflow

1. Create a branch from `main`.
2. Run a clean install:
   ```bash
   npm ci
   npm run build
   npm test
   npm run smoke
   ```
3. If you change ranking or retrieval, update `tests/fixtures/golden-queries.json` and add tests.
4. If you change ingestion or corpus, rebuild:
   ```bash
   npm run build:pack
   npm run pack:validate
   ```
5. Do not add secrets, local endpoints, or runtime RDi dependencies.

## Corpus rules

- `data/rdi-export` is internal development bootstrap.
- `data/pack` may live in the repository as an initial snapshot, but the npm package does not include it.
- Distribution Data Packs must be published as `.tgz` release assets.
- Keep canonical URL, source, version, category, and hash per document.

## Search quality

Any ranking improvement must protect golden queries such as:

- `CRTRPGMOD`
- `RNF0004`
- `CLLE`
- `DDS PF physical file`
- `DDS UNIQUE physical logical file`
- `SQLRPGLE embedded SQL /COPY /INCLUDE`

## Legal notice

Do not use IBM logos or suggest official endorsement. Keep `NOTICE.md` updated if you add new sources or Data Packs.

## Corpus and ranking contributions

To contribute documentary improvements or adjust retrieval:

### PowerShell

```powershell
node dist/src/cli.js pack lint-contribution --input .\my-corpus
npm run bench:golden
node dist/src/cli.js explain-ranking "SND-MSG Send a Message to the Joblog" --category ile-rpg
node dist/src/cli.js quality-report
```

### Bash

```bash
node dist/src/cli.js pack lint-contribution --input ./my-corpus
npm run bench:golden
node dist/src/cli.js explain-ranking "SND-MSG Send a Message to the Joblog" --category ile-rpg
node dist/src/cli.js quality-report
```

See also [`docs/CORPUS_CONTRIBUTION.md`](docs/CORPUS_CONTRIBUTION.md) and [`docs/RECIPES.md`](docs/RECIPES.md).
