# Installation and operation

Language: **English** | [Deutsch](de/INSTALLATION.md)

Practical guide to install, update, configure, and remove MCP IBM i Docs.

Requires Node.js 22 LTS or 24 LTS (`^22.0.0 || ^24.0.0`); both lines are validated in CI.

## npm package

The public runtime is at:

```bash
npm install -g @ckirsch94/ibmi-docs-mcp@latest
```

This installs two binaries and prepares local assets for the published version:

- `ibmi-docs`: CLI for diagnostics, search, and validation.
- `ibmi-docs-mcp`: MCP server over stdio.
- `~/.ibmi-docs/pack`: local documentary corpus with `manifest.json`, `normalized/`, and `ibmi-docs.sqlite`.

During `postinstall`, the Data Pack, IBM i fine-tuned E5-base bi-encoder,
query→corpus neural head, and mMARCO MiniLM cross-encoder reranker are downloaded from the corresponding public release. Each asset is validated by size and SHA-256 before installation; after install, queries work in local-only mode and do not require network.

Verified archives are stored in `~/.ibmi-docs-mcp/downloads`. For a corporate mirror configure `IBMI_DOCS_RUNTIME_ASSET_BASE_URL`; for a pre-provisioned cache configure `IBMI_DOCS_DOWNLOAD_CACHE`.

The question bank used during development is not installed or queried at runtime. Only the
quantized ONNX weights resulting from fine-tuning and the official documentary corpus ship.

The public MCP server starts by default in `agent` profile: it exposes a main entry
(`ibmi_docs_assist`) and hides advanced or maintenance tools so the agent is not distracted
by internal flows. IBM Docs sync is reserved for explicit CLI operation or for a
server deliberately started with an advanced profile and `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`.

## Recommended installation

### PowerShell

```powershell
npm install -g @ckirsch94/ibmi-docs-mcp@latest
ibmi-docs doctor
ibmi-docs validate-pack
ibmi-docs assist "Explain CRTRPGMOD and when it is preferable to CRTBNDRPG" --language RPGLE --ibmi-version 7.5
```

### Bash

```bash
npm install -g @ckirsch94/ibmi-docs-mcp@latest
ibmi-docs doctor
ibmi-docs validate-pack
ibmi-docs assist "Explain CRTRPGMOD and when it is preferable to CRTBNDRPG" --language RPGLE --ibmi-version 7.5
```

## Install a specific version

```bash
npm view @ckirsch94/ibmi-docs-mcp versions
npm install -g @ckirsch94/ibmi-docs-mcp@<published-version>
```

## Configure Codex

### Global npm installation

### PowerShell

```powershell
(Get-Command ibmi-docs-mcp.cmd).Source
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

### Bash

```bash
command -v ibmi-docs-mcp
```

Use that absolute path as `command`. Do not declare `IBMI_DOCS_PACK_DIR` unless you want to use an external or corporate pack different from the one installed in `~/.ibmi-docs/pack`.

Alternatively, generate the TOML using the real server path from the current installation:

```bash
ibmi-docs codex-config
```

## CLI locale

Human-facing CLI and `postinstall` messages support `en` (default) and `de`. Resolution order:

1. `--locale en|de`
2. `IBMI_DOCS_LOCALE=en|de`
3. `locale` in `~/.ibmi-docs/config.json` (or the file pointed to by `IBMI_DOCS_CONFIG`)
4. `en`

```bash
ibmi-docs --locale de doctor
IBMI_DOCS_LOCALE=de ibmi-docs --help
```

MCP tool titles, descriptions, and schemas stay English so agents keep a stable contract. With `--locale de`, CLI `assist` answers are written in German while IBM i command names and message IDs remain English.

## MCP tool profiles

`IBMI_DOCS_TOOL_PROFILE` controls which tools the agent sees:

| Profile | Recommended use | Visible tools |
| --- | --- | --- |
| `agent` | End users and generic agents. Default value. | Only `ibmi_docs_assist`; returns only the final answer. |
| `standard` | Agents or clients that understand specialized documentary tools. | `agent` + `resolve`, `answer`, `context`, `compile_guidance`, `explain_message`, `compare_versions`, `validate_code_context`. |
| `full` | Maintainers, semantic retrieval debugging, and manual audit. | All documentary read, search, retrieval, report, and trace tools. |
| `maintainer` | Same as `full`; reserved for advanced project operation. | All tools available for maintenance. |

Recommendation: leave `agent` for daily use. If you enable `full`, the agent sees low-level tools
again such as `ibmi_docs_search`, `ibmi_docs_read`, and `ibmi_docs_sections`; that is useful for
debugging but can worsen the experience for agents that do not know the MCP architecture.

### Source checkout installation

If you work from the repo, you can also generate a TOML block:

### PowerShell

```powershell
node dist/src/cli.js codex-config --pack D:\MCP-IBMiDocs\data\pack --server D:\MCP-IBMiDocs\dist\src\server.js --cwd D:\MCP-IBMiDocs
```

### Bash

```bash
node dist/src/cli.js codex-config --pack ~/Workspaces/MCP-IBMiDocs/data/pack --server ~/Workspaces/MCP-IBMiDocs/dist/src/server.js --cwd ~/Workspaces/MCP-IBMiDocs
```

## Update

### Migrate from 1.x to 2.0

The normal tool `ibmi_docs_assist` keeps its name, so an MCP configuration in `agent` profile
does not need changes. The breaking change affects only TypeScript integrations that imported
`CorpusRepository`: replace `searchSmart()` with `await search()` and `assistSmart()` or synchronous
stubs with `await assist()`. Ineffective parameters `audience`, `includeExamples`,
`includeCompileCommands`, and `strictCategory` were removed.

### Full npm installation

```bash
npm outdated -g @ckirsch94/ibmi-docs-mcp
npm install -g @ckirsch94/ibmi-docs-mcp@latest
ibmi-docs --version
ibmi-docs doctor
```

Updating npm changes the server/CLI and runs the asset installer again. Downloaded files are reused if size and SHA-256 match; a new version atomically installs its Data Pack and prepares local embedding and reranking models.

> `ibmi-docs --version` shows the CLI version. To filter documentation by IBM i release use `--ibmi-version` or `--release`, for example `ibmi-docs search "CRTRPGMOD" --ibmi-version 7.6`.

### Development from cloned repo

### PowerShell

```powershell
cd D:\MCP-IBMiDocs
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

This flow is only for contributors working from source. If you have local changes, commit or `git stash` before `git pull`.

### External Data Pack copied to another folder

### PowerShell

```powershell
cd D:\MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from D:\MCP-IBMiDocs\dist\ibmi-docs-pack.tgz --out <path-to-pack-in-use>
node dist/src/cli.js validate-pack --pack <path-to-pack-in-use>
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from ~/Workspaces/MCP-IBMiDocs/dist/ibmi-docs-pack.tgz --out <path-to-pack-in-use>
node dist/src/cli.js validate-pack --pack <path-to-pack-in-use>
```

### Data Pack from an authorized corporate URL

npm installation already manages the official asset declared in `runtime-assets.json` automatically. For a different corporate pack you can define an authorized URL:

The manifest may reuse immutable assets from a previous release when their hashes remain
compatible with the new runtime. `postinstall` validates the downloaded file, SQLite, and the
aggregate hash of all normalized texts. If it detects an incomplete or altered local pack, it
replaces it atomically instead of keeping it.

### PowerShell

```powershell
$env:IBMI_DOCS_PACK_LATEST_URL = 'https://your-host/ibmi-docs-pack.tgz'
ibmi-docs pack update --out <path-to-pack-in-use>
ibmi-docs pack verify --pack <path-to-pack-in-use>
```

### Bash

```bash
export IBMI_DOCS_PACK_LATEST_URL='https://your-host/ibmi-docs-pack.tgz'
ibmi-docs pack update --out <path-to-pack-in-use>
ibmi-docs pack verify --pack <path-to-pack-in-use>
```

If your organization distributes its own snapshots, you can also use the local flow with `pack archive` + `pack install --from`.

## Uninstall

### npm package

1. Remove the `mcp_servers.ibmi-docs` block from your MCP client.
2. Uninstall the global package:

```bash
npm uninstall -g @ckirsch94/ibmi-docs-mcp
```

3. Verify:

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

The corpus, models, and downloaded archives are kept so uninstalling the binary does not destroy offline data. If you also want to remove them:

### PowerShell

```powershell
Remove-Item -Recurse -Force "$HOME\.ibmi-docs", "$HOME\.ibmi-docs-mcp"
```

### Bash

```bash
rm -rf "$HOME/.ibmi-docs" "$HOME/.ibmi-docs-mcp"
```

### External Data Pack or local repo

Only if you no longer need it:

### PowerShell

```powershell
Remove-Item -LiteralPath 'D:\MCP-IBMiDocs' -Recurse -Force
```

### Bash

```bash
rm -rf ~/Workspaces/MCP-IBMiDocs
```

Do not delete the Data Pack if you share it with another installation or want to keep the offline corpus.

## Development from source

### PowerShell

```powershell
git clone https://github.com/h0w4r/MCP-IBMiDocs.git D:\MCP-IBMiDocs
cd D:\MCP-IBMiDocs
npm ci
npm run build
npm run test
npm run pack:validate
npm run smoke
node dist/src/cli.js doctor
```

### Bash

```bash
git clone https://github.com/h0w4r/MCP-IBMiDocs.git ~/Workspaces/MCP-IBMiDocs
cd ~/Workspaces/MCP-IBMiDocs
npm ci
npm run build
npm run test
npm run pack:validate
npm run smoke
node dist/src/cli.js doctor
```

## Corpus maintenance

These commands are for project maintainers or advanced users building their own
Data Pack. They are not part of the normal MCP agent flow:

```bash
node dist/src/cli.js sync-ibm --out data/ibm-docs-cache
node dist/src/cli.js build-pack --input data --out data/pack
node dist/src/cli.js pack archive --pack data/pack --out dist/ibmi-docs-pack.tgz
```

If you truly need to expose sync as an MCP tool, start the server with:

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

Without both variables, `ibmi_docs_sync` does not exist for the agent. This prevents a client from confusing
a maintenance action with a normal documentary query.

## Useful commands

```bash
ibmi-docs doctor
ibmi-docs diagnostics
ibmi-docs assist "Fix CLLE with RTVJOBA and MONMSG; I need steps and validation" --language CLLE --ibmi-version 7.5 --depth deep
ibmi-docs resolve "Explain SND-MSG with %MSG and %TARGET" --language RPGLE --ibmi-version 7.6
ibmi-docs resolve "Diagnose RNF5393 in an RPGLE compile" --language RPGLE
ibmi-docs resolve "Compare CRTRPGMOD between IBM i 7.3 and 7.6"
ibmi-docs search "DDS UNIQUE physical logical file" --category dds --limit 3
ibmi-docs report-query "SND-MSG Send a Message to the Joblog" --category ile-rpg --expected-title "SND-MSG" --out snd-msg-ranking.md
ibmi-docs validate-pack
```
