# IBM i Docs Data Packs

Language: **English** | [Deutsch](de/DATA_PACKS.md)

The repo includes `data/pack` for development and local use. Installing **this fork** from source (`npm install` in the checkout) runs `postinstall`, which assembles or downloads the compatible `data/pack` declared in `runtime-assets.json`. The upstream registry package `@ckirsch94/ibmi-docs-mcp` does the same for upstream builds only.

The development repository may keep `raw/` for traceability. The runtime asset
omits that original HTML to reduce download size: the installed MCP
works with SQLite, `manifest.json`, and `normalized/` text.

For **this fork**, the goal is `git clone` → `npm install` → `npm run build` → `npm link` on a clean machine without RDi. Upstream's goal remains `npm install -g @ckirsch94/ibmi-docs-mcp@latest` without cloning. External packs remain supported for organizations that want to test their own corpus or distribute internal snapshots.

## Create a local Data Pack archive

```bash
npm run build:pack
npm run pack:validate
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
```

## Install Data Pack from a local archive

### PowerShell

```powershell
node dist/src/cli.js pack install --from .\dist\ibmi-docs-pack.tgz
```

### Bash

```bash
node dist/src/cli.js pack install --from ./dist/ibmi-docs-pack.tgz
```

Default destination:

```text
~/.ibmi-docs/pack
```

You can also use an explicit directory:

### PowerShell

```powershell
node dist/src/cli.js pack install --from .\dist\ibmi-docs-pack.tgz --out $HOME\Workspaces\MCP-IBMiDocs\data\pack
```

### Bash

```bash
node dist/src/cli.js pack install --from ./dist/ibmi-docs-pack.tgz --out ~/Workspaces/MCP-IBMiDocs/data/pack
```

## Update the Data Pack from this fork

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull
npm install
npm run build
npm link
ibmi-docs doctor
ibmi-docs validate-pack
```

This refreshes the linked runtime and re-runs `postinstall` when needed, which downloads or reuses from cache the
signed assets declared by the runtime manifest. The installer validates SHA-256 and locally installs the Data Pack, fine-tuned E5
Transformer, query→corpus neural head, and cross-encoder reranker.

Upstream-only (not this fork): `npm install -g @ckirsch94/ibmi-docs-mcp@latest`.

## Update a Data Pack from a cloned repo

If you use the repo's own pack (`~/Workspaces/MCP-IBMiDocs/data/pack`), updating the repository and validating is enough:

### PowerShell

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
git pull --ff-only
npm install
npm run build
npm run pack:validate
node dist/src/cli.js doctor
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
git pull --ff-only
npm install
npm run build
npm run pack:validate
node dist/src/cli.js doctor
```

If you copied the pack to another folder or configured `IBMI_DOCS_PACK_DIR`, reinstall the local archive to that path:

### PowerShell

```powershell
cd $HOME\Workspaces\MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from .\dist\ibmi-docs-pack.tgz --out <path-to-pack-in-use>
node dist/src/cli.js validate-pack --pack <path-to-pack-in-use>
```

### Bash

```bash
cd ~/Workspaces/MCP-IBMiDocs
npm run pack:archive -- data/pack dist/ibmi-docs-pack.tgz
node dist/src/cli.js pack install --from ./dist/ibmi-docs-pack.tgz --out <path-to-pack-in-use>
node dist/src/cli.js validate-pack --pack <path-to-pack-in-use>
```

Compatible immutable assets may belong to a previous server release; their effective URLs and hashes are declared in `runtime-assets.json`. Do not use unauthorized mirrors unless you explicitly control `IBMI_DOCS_RUNTIME_ASSET_BASE_URL`.

## Runtime resolution

The server looks for the pack in this order:

1. `IBMI_DOCS_PACK_DIR`
2. `data/pack` relative to `cwd`
3. `~/.ibmi-docs/pack`
4. `data/pack` bundled with the server (development checkout only)

## Integrity

```bash
node dist/src/cli.js validate-pack
node dist/src/cli.js doctor
```
