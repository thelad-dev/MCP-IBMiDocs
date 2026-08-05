# MCP IBM i Docs

> [!WARNING]
> **Release 2.0.1.** MCP IBM i Docs is ready for community use, with npm installation, CLI, MCP server, and local document retrieval. Version 2 removes internal synchronous/decorative APIs and uses a single asynchronous neural core; patch 2.0.1 stabilizes cross-platform multi-evidence retrieval. It remains an evolving open source project: if you find edge cases, corpus gaps, or improvable responses, open an issue or PR.

Language: **English** | [Deutsch](README.de.md)

<p align="center">
  <img src="docs/assets/mcp-ibmi-docs-linkedin.png" alt="MCP IBM i Docs - LLM and IBM i documentation for developers" width="100%">
</p>

Community MCP for LLM agents to consult IBM i / AS400 documentation from a local corpus before answering questions about RPGLE, SQLRPGLE, CLLE, DDS, commands, messages, and Db2 for i.

The idea is simple: less "I think it worked like this" and more "I checked it against indexed IBM i documentation." The AS/400 already has enough mystique; no need to add hallucinations in a tie.

## What problem it solves

General-purpose LLMs often recall IBM i inconsistently: they mix releases, commands, compile parameters, RNF messages, or DDS details. This MCP adds a local documentary evidence layer so the agent can search, read, and cite context before helping you.

Use it for:

- explaining commands like `CRTRPGMOD`, `CRTSQLRPGI`, or `SND-MSG`;
- reviewing RPGLE, SQLRPGLE, CLLE, or DDS code;
- diagnosing documented messages like `RNF5393`;
- comparing documentation across IBM i 7.3, 7.4, 7.5, and 7.6;
- preparing compact context for Codex or other MCP clients.

## The essentials in 30 seconds

- **You do not need RDi installed** to use the MCP.
- **It does not use Eclipse Help at runtime**.
- **It does not depend on local RDi endpoints** or temporary bootstrap services.
- The npm package installs the server and CLI; during `postinstall` it downloads **compatible assets declared in `runtime-assets.json`**, verifies their integrity, and installs the Data Pack and models locally.
- The documentary corpus lives in SQLite with semantic vectors (`chunk_vectors`) and resolves without RDi.
- The default MCP profile is **agent-first**: the agent sees only `ibmi_docs_assist`.
- `ibmi_docs_assist` returns a single block with the final answer; it does not expose JSON, scores, IDs, retrieval plans, or internal documents.
- Retrieval combines a 768-dimensional multilingual E5-base, a neural `query→corpus` head trained against the pack's 7,027 documents, and an mMARCO MiniLM cross-encoder. Everything runs locally; there is no legacy exact-match route.
- Advanced/audit tools exist but stay hidden unless you enable an explicit profile.
- Maintenance tools, such as public IBM Docs sync, **are not exposed to the agent in normal runtime**.
- The public Data Pack is versioned in this repository under `data/pack` and published as an asset of the corresponding release.

## Quick installation

This repository is the **dtrywets fork** ([GitHub](https://github.com/dtrywets/MCP-IBMiDocs)). It is **not** published as `@ckirsch94/ibmi-docs-mcp` on npm. That package name is upstream; installing it from the registry installs upstream, not this fork (no EN/DE i18n overlay).

Prerequisite: Node.js 22 LTS or 24 LTS. Both lines are validated in CI; Node.js 22 is the conservative choice.

### 1. Install this fork from source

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

`npm install` runs `postinstall`: it assembles or downloads the Data Pack and neural models (release assets still come from the upstream-compatible `runtime-assets.json` URLs unless you override the mirror). `npm link` exposes `ibmi-docs` / `ibmi-docs-mcp` globally from this checkout.

### 2. Verify everything works

```bash
ibmi-docs doctor
ibmi-docs assist "Explain CRTRPGMOD and when it is preferable to CRTBNDRPG" --language RPGLE --ibmi-version 7.5
```

If `doctor` shows a resolved pack and `No RDi, no Eclipse Help, no local RDi endpoint`, you are good.

CLI UI language: `--locale de` or `IBMI_DOCS_LOCALE=de` (see [installation](docs/INSTALLATION.md#cli-locale)). Docs: [Deutsch](README.de.md).

More options: [installation, update, and uninstall](docs/INSTALLATION.md).

### Update or remove (this fork)

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs doctor

# Remove the linked global binaries
npm unlink -g @ckirsch94/ibmi-docs-mcp

# Optional: also remove corpus, models, and verified downloads
Remove-Item -Recurse -Force "$HOME\.ibmi-docs", "$HOME\.ibmi-docs-mcp"
```

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs doctor

# Remove the linked global binaries
npm unlink -g @ckirsch94/ibmi-docs-mcp

# Optional: also remove corpus, models, and verified downloads
rm -rf "$HOME/.ibmi-docs" "$HOME/.ibmi-docs-mcp"
```

If you use an external pack via `IBMI_DOCS_PACK_DIR`, update it separately from an authorized source on your team or from a `.tgz` generated from this repository.

### Upstream npm (not this fork)

Only if you want the **upstream** published package (without this fork's changes):

```bash
npm install -g @ckirsch94/ibmi-docs-mcp@latest
```

## Quick Codex setup

First locate the global binary:

### PowerShell

```powershell
(Get-Command ibmi-docs-mcp.cmd).Source
```

### Bash

```bash
command -v ibmi-docs-mcp
```

Example for `C:\Users\<user>\.codex\config.toml`:

```toml
[mcp_servers.ibmi-docs]
command = "C:/Users/<user>/AppData/Roaming/npm/ibmi-docs-mcp.cmd"
args = []
startup_timeout_sec = 30.0
tool_timeout_sec = 120.0

[mcp_servers.ibmi-docs.env]
IBMI_DOCS_TOOL_PROFILE = "agent"
```

You do not need to declare `IBMI_DOCS_PACK_DIR`: `postinstall` places the official pack in `~/.ibmi-docs/pack`. Use it only when pointing to a corporate or experimental pack.

You can also generate a correct block for the current installation, without assuming the MCP lives inside the project from which you run Codex:

```bash
ibmi-docs codex-config
```

Restart Codex and try something like:

```text
Use IBM i Docs to explain CRTRPGMOD and when it is preferable to CRTBNDRPG.
```

### Optional Skill for Codex

The MCP should work without a Skill, but the repo includes an optional Skill in `skills/ibmi-docs/SKILL.md`
for clients that support Skills. Use it as an onboarding layer: it reminds the agent that the main entry
is `ibmi_docs_assist`, that it should pass the full task/code/context, and that it should not use
maintenance tools to answer users.

## Usage examples

### In an MCP agent

```text
I am creating an SQLRPGLE program with EXEC SQL and /COPY.
Check the compile guide against IBM i Docs before proposing the command.
```

```text
I have RNF5393 in an RPGLE listing. Explain it and give me a review checklist.
```

```text
I need a DDS PF with unique keys. Look up DDS PF and UNIQUE documentation before generating the source.
```

### From the CLI

```bash
ibmi-docs assist "Fix CLLE with RTVJOBA and MONMSG; give steps and validation" --language CLLE --ibmi-version 7.5 --depth deep
ibmi-docs assist "How do I review active jobs and object/member locks? Use WRKACTJOB, WRKOBJLCK, DSPJOB, and WRKJOB if applicable" --language "IBM i administration" --depth deep
ibmi-docs assist "How do I compile SQLRPGLE with EXEC SQL" --language SQLRPGLE --depth deep
ibmi-docs assist "Explain SND-MSG, %MSG, and %TARGET" --language RPGLE --depth deep
ibmi-docs search "RNF5393" --category mensajes-rnf --limit 3
ibmi-docs explain-ranking "SND-MSG Send a Message to the Joblog" --category ile-rpg --ibmi-version 7.5
ibmi-docs report-query "SND-MSG Send a Message to the Joblog" --category ile-rpg --expected-title "SND-MSG" --out snd-msg-ranking.md
ibmi-docs doctor
```

> CLI note: `--version` is reserved for showing the `ibmi-docs` version. To filter by IBM i release use `--ibmi-version` or its alias `--release`.

### Local feedback to improve retrieval

When the requested version lacks sufficient evidence, the response may use documentation from another release and states that clearly in text. Ranking details remain in optional local traces, never in the agent's normal response.

The project **does not collect telemetry automatically**. Traces live on the user's machine. By default they store a truncated, pseudonymized SHA-256 fingerprint, length, and metrics; they do not store the query or code. The fingerprint helps group repeats but must not be treated as cryptographic anonymization. If the operator needs a sanitized preview they must deliberately enable `IBMI_DOCS_TRACE_INCLUDE_QUERY=1`; even redacted, that mode is diagnostic and may retain sensitive context.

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

The report helps open reproducible issues for difficult queries. Those cases feed real improvements to the corpus, evaluation, embeddings, or fine-tuning; they are not fixed by adding aliases or manual rules.

## MCP tools

### Recommended profile for agents

By default the server starts with `IBMI_DOCS_TOOL_PROFILE=agent`. In that mode the agent does not have to choose among twenty tools: it sees a single universal entry.

| Tool visible by default | Purpose |
| --- | --- |
| `ibmi_docs_assist` | Receives the full task and returns only the final technical answer. Retrieval, reading, reranking, and relevance control stay internal. |

Practical rule for agents: use `ibmi_docs_assist` with the full task, code if present, language, and version. The normal response contains no documentary telemetry. To inspect indexes or diagnostics, a maintainer must deliberately enable an advanced profile.

### Advanced profiles

If you are a maintainer, corpus auditor, or debugging semantic retrieval, start the server with:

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

In `standard` or `full`, tools such as:

| Advanced tool | Use |
| --- | --- |
| `ibmi_docs_resolve` | Compatibility: routes to the same neural orchestrator as `ibmi_docs_assist`. |
| `ibmi_docs_answer` | Compatibility: self-contained answer via `ibmi_docs_assist`. |
| `ibmi_docs_context` | Compatibility: self-contained context via `ibmi_docs_assist`. |
| `ibmi_docs_compile_guidance` | Compatibility: documentary guidance via `ibmi_docs_assist`. |
| `ibmi_docs_explain_message` | Compatibility: diagnosis via `ibmi_docs_assist`. |
| `ibmi_docs_compare_versions` | Comparison across IBM i releases when auditing manually. |
| `ibmi_docs_search` / `ibmi_docs_read` / `ibmi_docs_sections` | Low level for manual exploration, audit, or semantic retrieval debugging. |

Note for operators: `ibmi_docs_sync` is not part of the default public MCP set. It registers only if you start the server with `IBMI_DOCS_TOOL_PROFILE=full` or `maintainer` **and** `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`; for end users and normal agents it does not appear as an invocable tool. The recommended flow for corpus maintenance remains in the CLI (`sync-ibm`, `build-pack`, `pack archive/install`) and must not be confused with documentary query at runtime.

## What the project includes

- TypeScript MCP server over stdio.
- `ibmi-docs` CLI.
- One-shot `ibmi_docs_assist` tool with a compact public response and internal multi-stage neural engine.
- Residual neural `query→corpus` head that learns to navigate real documents without aliases,
  regex, intent categories, or hard-coded terms at runtime.
- Multilingual cross-encoder reranking to reduce thematic matches that do not actually answer the question.
- Improved retrieval for administrative commands that do not always have their own canonical page in IBM Docs/RDi, such as `WRKACTJOB`, `WRKOBJLCK`, `DSPJOB`, and `WRKJOB`.
- Local versioned corpus as a Data Pack (`manifest.json`, `raw/`, `normalized/`, `ibmi-docs.sqlite`).
- Local semantic vector index in SQLite for commands, messages, DDS, SQLRPGLE, CLLE, and RPGLE.
- Version-aware semantic retrieval with guardrails to avoid citing irrelevant evidence when searching for commands, opcodes, BIFs, or messages.
- Document classification (`topic`, `reference`, `index`, `landing`, `stub`), canonical keys, structural sections, and reproducible semantic retrieval reports.
- Golden documentary retrieval tests and extended benchmark.
- CI workflows for build, tests, smoke, pack validation, and anti-RDi dependency checks.

## Data Pack and sources

The Data Pack combines:

- initial export from local RDi help, used only as development bootstrap;
- public IBM Docs for IBM i 7.3, 7.4, 7.5, and 7.6.

Complementary public IBM sources:

- <https://www.ibm.com/docs/en/i/7.6.0>
- <https://www.ibm.com/docs/en/i/7.5.0>
- <https://www.ibm.com/docs/en/i/7.4.0>
- <https://www.ibm.com/docs/en/i/7.3.0>

Corpus details: [docs/DATA_PACKS.md](docs/DATA_PACKS.md).

## Contributing

The most useful contributions are usually small and verifiable:

- a query that ranks poorly;
- a new golden case;
- a README/docs improvement;
- a missing documentary category;
- a recipe for RPGLE, SQLRPGLE, CLLE, DDS, or Db2 for i.

For technical changes:

```bash
npm ci
npm run build
npm run test
npm run pack:validate
npm run smoke
```

Useful guides:

- [Agent workflows](docs/AGENT_WORKFLOWS.md)
- [Usage recipes](docs/RECIPES.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Corpus contribution](docs/CORPUS_CONTRIBUTION.md)

## Distribution

- This fork (source of truth for EN/DE i18n): <https://github.com/dtrywets/MCP-IBMiDocs>
- Upstream GitHub: <https://github.com/h0w4r/MCP-IBMiDocs>
- Upstream npm (not this fork): <https://www.npmjs.com/package/@ckirsch94/ibmi-docs-mcp>

Install this fork from source (`npm install` + `npm run build` + `npm link`). The package name remains `@ckirsch94/ibmi-docs-mcp` so upstream merges stay simple; that registry package is still upstream until you publish a fork build yourself. `postinstall` downloads compatible assets declared in `runtime-assets.json`, validates size and SHA-256, and caches them locally.

## Legal notice and trademarks

This is a community, unofficial project. IBM, IBM i, AS/400, Rational Developer for i, RDi, and other related names are trademarks or designations of IBM or their respective owners.

The project is not affiliated with, sponsored by, or endorsed by IBM. Documentary content is used for interoperability, technical reference, research, learning, and development assistance. If you are a rights holder and believe material should be adjusted or removed, open an issue for review.

## License

ISC. See [LICENSE](LICENSE).
