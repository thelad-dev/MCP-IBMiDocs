# Corpus contribution flow

Language: **English** | [Deutsch](de/CORPUS_CONTRIBUTION.md)

This project accepts corpus improvements when they are traceable, redistributable, and useful for IBM i/AS400 development. Do not submit local endpoints, credentials, private dumps, or material whose redistribution you cannot justify.

## Expected structure

A documentary contribution must include:

```text
manifest.json
raw/
normalized/
```

Each manifest document must include at minimum:

- `id`
- `title`
- `sourceKind`
- `canonicalUrl`
- `category`
- `version`
- `rawHtmlPath`
- `normalizedTextPath`
- `sha256`

## Local validation

### PowerShell

```powershell
node dist/src/cli.js pack lint-contribution --input .\my-corpus
node dist/src/cli.js build-pack --input data --out data/pack
node dist/src/cli.js pack verify --pack data/pack
npm run bench:golden
```

### Bash

```bash
node dist/src/cli.js pack lint-contribution --input ./my-corpus
node dist/src/cli.js build-pack --input data --out data/pack
node dist/src/cli.js pack verify --pack data/pack
npm run bench:golden
```

## Practical rules

- Do not include `127.0.0.1`, `localhost`, `52070`, or RDi/Eclipse Help paths as runtime requirements.
- Keep existing categories when possible: `ile-rpg`, `cl-clle`, `dds`, `sql-db2-for-i`, `mensajes-rnf`, `ile-cobol`, `ile-c-cpp`.
- Prefer complete normalized text, not just index or TOC.
- Keep the public canonical URL when it exists.
- If the document is a redirect or very short index page, note it or avoid making it primary evidence.

## What to check before the PR

1. `npm run build`
2. `npm test`
3. `npm run smoke`
4. `npm run pack:validate`
5. `npm run bench:golden`

If the benchmark drops, include the explanation and affected queries. Agents hate silent regressions; so do we, just with coffee.
