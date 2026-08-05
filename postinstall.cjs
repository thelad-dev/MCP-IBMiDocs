#!/usr/bin/env node
const fs = require("node:fs/promises");
const { createReadStream, createWriteStream } = require("node:fs");
const crypto = require("node:crypto");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const tar = require("tar");
const { resolveLocale, setLocale, t } = require("./locales/i18n.cjs");

const MODEL_ID = "ibmi-docs/multilingual-e5-base-ibmi-v1";
const MODEL_DIRECTORY = "ibmi-e5-base-finetuned-v1";
const MODEL_DTYPE = "q8";
const MODEL_SHA256 = "fdb18cfc1799759960636d59432d680cbf25a048df10b430b40347f171bad1ba";
const BUNDLED_MODEL_DIR = path.join(__dirname, "models", MODEL_DIRECTORY);
const RERANKER_MODEL_ID = "ibmi-docs/mmarco-minilm-ibmi-reranker-v1";
const RERANKER_DIRECTORY = "ibmi-reranker-finetuned-v1";
const RERANKER_DTYPE = "q8";
const RERANKER_SHA256 = "9ff4941522f54a7ea348f0fe6543d646409c5870bbede92ee8275dbc680a9953";
const BUNDLED_RERANKER_DIR = path.join(__dirname, "models", RERANKER_DIRECTORY);
const QUERY_HEAD_MODEL_ID = "ibmi-docs/e5-query-to-corpus-head-v1";
const QUERY_HEAD_DIRECTORY = "ibmi-neural-query-head-v1";
const QUERY_HEAD_SHA256 = "5763055a6cb9b7daffcbbf305d92335ea61ec113431cf19f880f7fb516db81bf";
const BUNDLED_QUERY_HEAD_DIR = path.join(__dirname, "models", QUERY_HEAD_DIRECTORY);
const BUNDLED_PACK_DIR = path.join(__dirname, "data", "pack");
const SQLITE_PARTS_MANIFEST = path.join(BUNDLED_PACK_DIR, "ibmi-docs.sqlite.parts.json");
const CACHE_DIR = process.env.IBMI_DOCS_MODEL_CACHE || path.join(os.homedir(), ".ibmi-docs-mcp", "models");
const MARKER_FILE = path.join(CACHE_DIR, "ibmi-docs-embedding-model.json");
const RERANKER_MARKER_FILE = path.join(CACHE_DIR, "ibmi-docs-reranker-model.json");
const QUERY_HEAD_MARKER_FILE = path.join(CACHE_DIR, "ibmi-docs-query-head.json");
const RUNTIME_ASSETS_FILE = path.join(__dirname, "runtime-assets.json");
const DOWNLOAD_CACHE_DIR = process.env.IBMI_DOCS_DOWNLOAD_CACHE
  || path.join(os.homedir(), ".ibmi-docs-mcp", "downloads");
const USER_PACK_DIR = path.join(os.homedir(), ".ibmi-docs", "pack");
const INSTALL_LOCK_FILE = path.join(os.homedir(), ".ibmi-docs-mcp", "install.lock");
const INSTALL_LOCK_STALE_MS = 5 * 60_000;
const INSTALL_LOCK_HEARTBEAT_MS = 15_000;

async function main() {
  setLocale(resolveLocale());
  const installLock = await acquireInstallLock();
  try {
    const skipModels = process.env.IBMI_DOCS_SKIP_MODEL_INSTALL === "1";
    const sources = await resolveInstallationSources(!skipModels);
    try {
      if (sources.packKind === "bundled") {
        await assembleBundledSqliteAtomically(sources.packDir);
      } else if (sources.packKind === "downloaded") {
        await installDownloadedPackAtomically(
          sources.packDir,
          sources.runtimeManifest.corpusVersion,
          sources.runtimeManifest.checks.sqliteSha256,
          sources.runtimeManifest.checks.normalizedTreeSha256
        );
      } else {
        console.log(t("postinstall.pack_already_installed", { version: sources.runtimeManifest.corpusVersion }));
      }
      if (skipModels) {
        console.log(`[ibmi-docs] ${t("postinstall.skip_models")}`);
        return;
      }

      await fs.mkdir(CACHE_DIR, { recursive: true });
      const explicitModel = process.env.IBMI_DOCS_EMBEDDING_MODEL?.trim();
      const localModelDir = explicitModel ? path.resolve(explicitModel) : path.join(CACHE_DIR, MODEL_DIRECTORY);
      console.log(`[ibmi-docs] ${t("postinstall.preparing_embedding", { modelId: MODEL_ID })}`);
      console.log(`[ibmi-docs] ${t("postinstall.model_cache", { cacheDir: CACHE_DIR })}`);

      if (!explicitModel) {
        await installModelAtomically(
          path.join(sources.modelsDir, MODEL_DIRECTORY),
          localModelDir,
          MODEL_SHA256,
          "bi-encoder"
        );
      }
      const modelFile = path.join(localModelDir, "onnx", "model_quantized.onnx");
      const modelSha256 = await sha256File(modelFile);
      if (!explicitModel && modelSha256 !== MODEL_SHA256) {
        throw new Error(t("postinstall.invalid_embedding_hash", { hash: modelSha256 }));
      }

      const {
        AutoModelForSequenceClassification,
        AutoTokenizer,
        env,
        pipeline: transformerPipeline
      } = await import("@huggingface/transformers");
      env.cacheDir = CACHE_DIR;
      env.allowRemoteModels = false;

      const extractor = await transformerPipeline("feature-extraction", localModelDir, { dtype: MODEL_DTYPE });
      const prefixes = { queryPrefix: "query: ", passagePrefix: "passage: " };
      const output = await extractor(`${prefixes.queryPrefix}IBM i Docs semantic model installation check`, { pooling: "mean", normalize: true });
      const list = output.tolist();
      const vector = Array.isArray(list[0]) ? list[0] : list;
      if (!Array.isArray(vector) || vector.length < 128) {
        throw new Error(t("postinstall.embedding_dimensions", {
          modelId: MODEL_ID,
          dimensions: Array.isArray(vector) ? vector.length : "n/a"
        }));
      }

      await fs.writeFile(MARKER_FILE, JSON.stringify({
        modelId: MODEL_ID,
        localPath: localModelDir,
        dtype: MODEL_DTYPE,
        modelSha256,
        dimensions: vector.length,
        cacheDir: CACHE_DIR,
        installedAt: new Date().toISOString(),
        runtimePolicy: "download-at-install-update; runtime-local-only",
        queryPrefix: prefixes.queryPrefix,
        passagePrefix: prefixes.passagePrefix
      }, null, 2), "utf8");
      console.log(`[ibmi-docs] ${t("postinstall.embedding_ready")}`);

      // Fine-tuned reranker ships fragmented inside the model asset. It is
      // rebuilt locally and does not use the network again during queries.
      console.log(`[ibmi-docs] ${t("postinstall.preparing_reranker", { modelId: RERANKER_MODEL_ID, dtype: RERANKER_DTYPE })}`);
      const explicitReranker = process.env.IBMI_DOCS_RERANKER_MODEL?.trim();
      const localRerankerDir = explicitReranker ? path.resolve(explicitReranker) : path.join(CACHE_DIR, RERANKER_DIRECTORY);
      if (!explicitReranker) {
        await installModelAtomically(
          path.join(sources.modelsDir, RERANKER_DIRECTORY),
          localRerankerDir,
          RERANKER_SHA256,
          "reranker"
        );
      }
      const rerankerFile = path.join(localRerankerDir, "onnx", "model_quantized.onnx");
      const rerankerSha256 = await sha256File(rerankerFile);
      if (!explicitReranker && rerankerSha256 !== RERANKER_SHA256) {
        throw new Error(t("postinstall.invalid_reranker_hash", { hash: rerankerSha256 }));
      }
      env.allowRemoteModels = false;
      const tokenizer = await AutoTokenizer.from_pretrained(localRerankerDir, { local_files_only: true });
      const reranker = await AutoModelForSequenceClassification.from_pretrained(localRerankerDir, {
        dtype: RERANKER_DTYPE,
        local_files_only: true
      });
      const rerankerInputs = tokenizer(
        ["What command invokes RLU?"],
        {
          text_pair: ["Start Report Layout Utility (STRRLU) command"],
          padding: true,
          truncation: true,
          max_length: 128
        }
      );
      const rerankerOutput = await reranker(rerankerInputs);
      const rerankerLogits = rerankerOutput.logits.tolist();
      const rerankerLogit = Array.isArray(rerankerLogits[0]) ? rerankerLogits[0][0] : rerankerLogits[0];
      if (!Number.isFinite(Number(rerankerLogit))) {
        throw new Error(t("postinstall.invalid_reranker_logit", { modelId: RERANKER_MODEL_ID }));
      }
      await fs.writeFile(RERANKER_MARKER_FILE, JSON.stringify({
        modelId: RERANKER_MODEL_ID,
        localPath: localRerankerDir,
        dtype: RERANKER_DTYPE,
        modelSha256: rerankerSha256,
        cacheDir: CACHE_DIR,
        installedAt: new Date().toISOString(),
        runtimePolicy: "download-at-install-update; runtime-local-only"
      }, null, 2), "utf8");
      console.log(`[ibmi-docs] ${t("postinstall.reranker_ready")}`);

      // The query->corpus head installs as a required component from the same
      // signed asset, with no alternate path via textual matches.
      const queryHeadSourceDir = path.join(sources.modelsDir, QUERY_HEAD_DIRECTORY);
      const localQueryHeadDir = path.join(CACHE_DIR, QUERY_HEAD_DIRECTORY);
      const queryHeadManifest = JSON.parse(
        await fs.readFile(path.join(queryHeadSourceDir, "model-manifest.json"), "utf8")
      );
      if (queryHeadManifest.weightsSha256 !== QUERY_HEAD_SHA256) {
        throw new Error(t("postinstall.query_head_manifest_mismatch"));
      }
      await installQueryHeadAtomically(queryHeadSourceDir, localQueryHeadDir, QUERY_HEAD_SHA256);
      const queryHeadSha256 = await sha256File(path.join(localQueryHeadDir, "neural-query-head.f32"));
      await fs.writeFile(QUERY_HEAD_MARKER_FILE, JSON.stringify({
        modelId: QUERY_HEAD_MODEL_ID,
        localPath: localQueryHeadDir,
        weightsSha256: queryHeadSha256,
        installedAt: new Date().toISOString(),
        runtimePolicy: "required-neural-query-to-corpus-only"
      }, null, 2), "utf8");
      console.log(`[ibmi-docs] ${t("postinstall.query_head_ready")}`);
    } finally {
      for (const temporary of sources.cleanupDirs) {
        await fs.rm(temporary, { recursive: true, force: true });
      }
    }
  } finally {
    await releaseInstallLock(installLock);
  }
}

async function resolveInstallationSources(includeModels) {
  const bundledPackReady = await pathExists(path.join(BUNDLED_PACK_DIR, "manifest.json"))
    && (await pathExists(path.join(BUNDLED_PACK_DIR, "ibmi-docs.sqlite"))
      || await pathExists(SQLITE_PARTS_MANIFEST));
  const bundledModelsReady = await pathExists(path.join(BUNDLED_MODEL_DIR, "model-manifest.json"))
    && await pathExists(path.join(BUNDLED_RERANKER_DIR, "model-manifest.json"))
    && await pathExists(path.join(BUNDLED_QUERY_HEAD_DIR, "model-manifest.json"));

  if (bundledPackReady && (!includeModels || bundledModelsReady)) {
    return {
      packKind: "bundled",
      packDir: BUNDLED_PACK_DIR,
      modelsDir: path.join(__dirname, "models"),
      runtimeManifest: null,
      cleanupDirs: []
    };
  }

  const runtimeManifest = await readRuntimeAssetsManifest();
  const cleanupDirs = [];
  let packDir = BUNDLED_PACK_DIR;
  let packKind = "bundled";
  let modelsDir = path.join(__dirname, "models");

  try {
    if (!bundledPackReady) {
      if (await installedPackMatches(runtimeManifest)) {
        packDir = USER_PACK_DIR;
        packKind = "installed";
      } else {
        const extractedPack = await downloadAndExtractAsset(runtimeManifest.assets.pack);
        packDir = extractedPack.rootDir;
        packKind = "downloaded";
        cleanupDirs.push(extractedPack.temporaryDir);
      }
    }
    if (includeModels && !bundledModelsReady) {
      const extractedModels = await downloadAndExtractAsset(runtimeManifest.assets.models);
      modelsDir = extractedModels.rootDir;
      cleanupDirs.push(extractedModels.temporaryDir);
    }

    return { packKind, packDir, modelsDir, runtimeManifest, cleanupDirs };
  } catch (error) {
    for (const temporary of cleanupDirs) {
      await fs.rm(temporary, { recursive: true, force: true }).catch(() => undefined);
    }
    throw error;
  }
}

async function readRuntimeAssetsManifest() {
  const manifest = JSON.parse(await fs.readFile(RUNTIME_ASSETS_FILE, "utf8"));
  if (manifest.schemaVersion !== 1 || !manifest.assets?.pack || !manifest.assets?.models) {
    throw new Error(t("postinstall.runtime_manifest_schema"));
  }
  if (!manifest.corpusVersion || !manifest.checks?.sqliteSha256 || !manifest.checks?.normalizedTreeSha256) {
    throw new Error(t("postinstall.runtime_manifest_incomplete"));
  }
  for (const [name, asset] of Object.entries(manifest.assets)) {
    if (!asset.fileName || !asset.url || !asset.sha256 || !asset.root || !Number.isFinite(asset.bytes)) {
      throw new Error(t("postinstall.runtime_asset_incomplete", { name }));
    }
  }
  return manifest;
}

async function downloadAndExtractAsset(asset) {
  await fs.mkdir(DOWNLOAD_CACHE_DIR, { recursive: true });
  const cachedFile = path.join(DOWNLOAD_CACHE_DIR, asset.fileName);
  let cacheValid = false;
  try {
    const stat = await fs.stat(cachedFile);
    cacheValid = stat.size === asset.bytes && await sha256File(cachedFile) === asset.sha256;
  } catch {
    cacheValid = false;
  }

  if (!cacheValid) {
    const temporaryDownload = `${cachedFile}.download-${process.pid}-${Date.now()}`;
    const sourceUrl = resolveAssetUrl(asset);
    console.log(`[ibmi-docs] ${t("postinstall.downloading_asset", { url: sourceUrl })}`);
    let installed = false;
    let lastError;
    try {
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        await fs.rm(temporaryDownload, { force: true });
        try {
          await downloadHttpAsset(sourceUrl, temporaryDownload, asset.bytes);
          const stat = await fs.stat(temporaryDownload);
          const hash = await sha256File(temporaryDownload);
          if (stat.size !== asset.bytes || hash !== asset.sha256) {
            throw new Error(t("postinstall.invalid_integrity", {
              fileName: asset.fileName,
              bytes: stat.size,
              sha256: hash
            }));
          }
          installed = true;
          break;
        } catch (error) {
          lastError = error;
          if (attempt < 3) {
            console.warn(`[ibmi-docs] ${t("postinstall.retry_download", { attempt: attempt + 1, fileName: asset.fileName })}`);
            await delay(1_000 * attempt);
          }
        }
      }
      if (!installed) throw lastError || new Error(t("postinstall.download_failed", { fileName: asset.fileName }));
      await fs.rm(cachedFile, { force: true });
      await fs.rename(temporaryDownload, cachedFile);
    } catch (error) {
      await fs.rm(temporaryDownload, { force: true });
      throw error;
    }
  } else {
    console.log(`[ibmi-docs] ${t("postinstall.cached_asset", { fileName: asset.fileName })}`);
  }

  const temporaryDir = await fs.mkdtemp(path.join(os.tmpdir(), "ibmi-docs-asset-"));
  try {
    await tar.x({
      cwd: temporaryDir,
      file: cachedFile,
      preservePaths: false,
      strict: true,
      filter: (entryPath, entry) => {
        if (!isSafeArchivePath(entryPath)) throw new Error(t("postinstall.unsafe_archive_path", { path: entryPath }));
        const entryType = String(entry.type || "");
        if (entryType === "SymbolicLink" || entryType === "Link") {
          throw new Error(t("postinstall.forbidden_link", { path: entryPath }));
        }
        return true;
      }
    });
    const rootDir = path.resolve(temporaryDir, asset.root);
    if (!rootDir.startsWith(`${path.resolve(temporaryDir)}${path.sep}`)) {
      throw new Error(t("postinstall.unsafe_asset_root", { root: asset.root }));
    }
    await fs.access(rootDir);
    await assertNoSymbolicLinks(rootDir);
    return { rootDir, temporaryDir };
  } catch (error) {
    await fs.rm(temporaryDir, { recursive: true, force: true });
    throw error;
  }
}

async function downloadHttpAsset(sourceUrl, destination, expectedBytes, redirectsRemaining = 8) {
  const parsed = new URL(sourceUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(t("postinstall.forbidden_protocol", { protocol: parsed.protocol }));
  }
  const client = parsed.protocol === "https:" ? https : http;
  await new Promise((resolve, reject) => {
    const request = client.get(parsed, {
      headers: {
        "User-Agent": "MCP-IBMiDocs-postinstall",
        Accept: "application/octet-stream"
      }
    }, (response) => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        if (redirectsRemaining <= 0) {
          reject(new Error(t("postinstall.too_many_redirects", { url: sourceUrl })));
          return;
        }
        const redirected = new URL(response.headers.location, parsed).toString();
        downloadHttpAsset(redirected, destination, expectedBytes, redirectsRemaining - 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error(t("postinstall.http_download_failed", { status, url: sourceUrl })));
        return;
      }
      const declaredBytes = Number(response.headers["content-length"] || 0);
      if (declaredBytes > expectedBytes) {
        response.resume();
        reject(new Error(t("postinstall.asset_declared_too_large", { declared: declaredBytes, expected: expectedBytes })));
        return;
      }
      let downloaded = 0;
      let nextProgress = 10;
      const byteGuard = new Transform({
        transform(chunk, _encoding, callback) {
          downloaded += chunk.length;
          if (downloaded > expectedBytes) {
            callback(new Error(t("postinstall.asset_exceeds_size", { expected: expectedBytes })));
            return;
          }
          const progress = Math.floor((downloaded / expectedBytes) * 100);
          if (progress >= nextProgress) {
            console.log(`[ibmi-docs] ${t("postinstall.download_progress", {
              progress: Math.min(progress, 100),
              downloaded,
              expected: expectedBytes
            })}`);
            nextProgress += 10;
          }
          callback(null, chunk);
        }
      });
      pipeline(response, byteGuard, createWriteStream(destination)).then(resolve, reject);
    });
    request.setTimeout(120_000, () => request.destroy(new Error(t("postinstall.download_timeout", { url: sourceUrl }))));
    request.on("error", reject);
  });
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function resolveAssetUrl(asset) {
  const override = process.env.IBMI_DOCS_RUNTIME_ASSET_BASE_URL?.trim();
  if (!override) return asset.url;
  const normalizedBase = override.endsWith("/") ? override : `${override}/`;
  return new URL(asset.fileName, normalizedBase).toString();
}

async function installDownloadedPackAtomically(
  source,
  expectedCorpusVersion,
  expectedSqliteSha256,
  expectedNormalizedTreeSha256
) {
  await validatePackIntegrity(
    source,
    expectedCorpusVersion,
    expectedSqliteSha256,
    expectedNormalizedTreeSha256
  );

  await fs.mkdir(path.dirname(USER_PACK_DIR), { recursive: true });
  const temporary = `${USER_PACK_DIR}.install-${process.pid}-${Date.now()}`;
  const backup = `${USER_PACK_DIR}.backup-${process.pid}-${Date.now()}`;
  await fs.rm(temporary, { recursive: true, force: true });
  await fs.rm(backup, { recursive: true, force: true });
  await fs.cp(source, temporary, { recursive: true, force: true });
  try {
    await validatePackIntegrity(
      temporary,
      expectedCorpusVersion,
      expectedSqliteSha256,
      expectedNormalizedTreeSha256
    );
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true });
    throw error;
  }

  let previousMoved = false;
  try {
    if (await pathExists(USER_PACK_DIR)) {
      await fs.rename(USER_PACK_DIR, backup);
      previousMoved = true;
    }
    await fs.rename(temporary, USER_PACK_DIR);
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true });
    if (previousMoved && !await pathExists(USER_PACK_DIR)) {
      await fs.rename(backup, USER_PACK_DIR);
    }
    throw error;
  }
  // The new destination is already confirmed. Failure to delete the backup does
  // not invalidate installation or cause an ambiguous rollback.
  await fs.rm(backup, { recursive: true, force: true }).catch((error) => {
    console.warn(`[ibmi-docs] ${t("postinstall.backup_cleanup_failed", {
      backup,
      message: error instanceof Error ? error.message : String(error)
    })}`);
  });
  console.log(`[ibmi-docs] ${t("postinstall.pack_installed", { version: expectedCorpusVersion, dir: USER_PACK_DIR })}`);
}

async function installedPackMatches(runtimeManifest) {
  try {
    await validatePackIntegrity(
      USER_PACK_DIR,
      runtimeManifest.corpusVersion,
      runtimeManifest.checks.sqliteSha256,
      runtimeManifest.checks.normalizedTreeSha256
    );
    return true;
  } catch {
    return false;
  }
}

async function validatePackIntegrity(
  packDir,
  expectedCorpusVersion,
  expectedSqliteSha256,
  expectedNormalizedTreeSha256
) {
  const manifest = JSON.parse(await fs.readFile(path.join(packDir, "manifest.json"), "utf8"));
  if (manifest.corpusVersion !== expectedCorpusVersion) {
    throw new Error(t("postinstall.unexpected_pack_version", { version: manifest.corpusVersion }));
  }
  const sqliteSha256 = await sha256File(path.join(packDir, "ibmi-docs.sqlite"));
  if (sqliteSha256 !== expectedSqliteSha256) {
    throw new Error(t("postinstall.sqlite_sha_mismatch"));
  }
  const normalizedTreeSha256 = await sha256NormalizedTree(packDir, manifest.documents);
  if (normalizedTreeSha256 !== expectedNormalizedTreeSha256) {
    throw new Error(t("postinstall.normalized_tree_mismatch"));
  }
}

async function sha256NormalizedTree(packDir, documents) {
  if (!Array.isArray(documents) || documents.length === 0) {
    throw new Error(t("postinstall.manifest_no_documents"));
  }
  const aggregate = crypto.createHash("sha256");
  const seen = new Set();
  const root = path.resolve(packDir);
  const physicalRoot = await fs.realpath(root);
  const sorted = [...documents].sort((left, right) =>
    String(left.normalizedTextPath).localeCompare(String(right.normalizedTextPath))
  );

  for (const document of sorted) {
    const relative = String(document.normalizedTextPath || "").replace(/\\/g, "/");
    if (!relative || seen.has(relative)) {
      throw new Error(t("postinstall.normalized_path_invalid", { path: relative || "(empty)" }));
    }
    seen.add(relative);
    const candidate = path.resolve(root, relative);
    const lexicalRelative = path.relative(root, candidate);
    if (lexicalRelative.startsWith("..") || path.isAbsolute(lexicalRelative)) {
      throw new Error(t("postinstall.normalized_path_outside", { path: relative }));
    }
    const stat = await fs.lstat(candidate);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error(t("postinstall.normalized_path_not_regular", { path: relative }));
    }
    const physicalCandidate = await fs.realpath(candidate);
    const physicalRelative = path.relative(physicalRoot, physicalCandidate);
    if (physicalRelative.startsWith("..") || path.isAbsolute(physicalRelative)) {
      throw new Error(t("postinstall.normalized_resolves_outside", { path: relative }));
    }
    aggregate.update(relative).update("\0").update(await sha256File(physicalCandidate)).update("\n");
  }
  return aggregate.digest("hex");
}

async function assertNoSymbolicLinks(root) {
  const entries = await fs.readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(root, entry.name);
    if (entry.isSymbolicLink()) throw new Error(t("postinstall.asset_symlink", { path: entryPath }));
    if (entry.isDirectory()) await assertNoSymbolicLinks(entryPath);
  }
}

function isSafeArchivePath(entryPath) {
  const normalized = String(entryPath || "").replace(/\\/g, "/");
  if (!normalized || normalized === ".") return true;
  if (path.posix.isAbsolute(normalized) || /^[a-z]:/i.test(normalized)) return false;
  const clean = path.posix.normalize(normalized);
  return clean !== ".." && !clean.startsWith("../") && !clean.includes("/../");
}

async function acquireInstallLock(lockFile = INSTALL_LOCK_FILE, options = {}) {
  const waitMs = options.waitMs ?? 120_000;
  const staleMs = options.staleMs ?? INSTALL_LOCK_STALE_MS;
  const heartbeatMs = options.heartbeatMs ?? INSTALL_LOCK_HEARTBEAT_MS;
  const owner = crypto.randomUUID();
  await fs.mkdir(path.dirname(lockFile), { recursive: true });
  const deadline = Date.now() + waitMs;
  while (true) {
    try {
      const handle = await fs.open(lockFile, "wx");
      try {
        await handle.writeFile(JSON.stringify({ owner, pid: process.pid, createdAt: new Date().toISOString() }));
        await handle.sync();
      } finally {
        await handle.close();
      }
      const heartbeat = setInterval(async () => {
        try {
          const current = JSON.parse(await fs.readFile(lockFile, "utf8"));
          if (current.owner !== owner) {
            clearInterval(heartbeat);
            return;
          }
          const now = new Date();
          await fs.utimes(lockFile, now, now);
        } catch {
          clearInterval(heartbeat);
        }
      }, heartbeatMs);
      heartbeat.unref?.();
      return { owner, heartbeat, file: lockFile };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      try {
        const firstStat = await fs.stat(lockFile);
        const firstOwner = JSON.parse(await fs.readFile(lockFile, "utf8")).owner;
        if (Date.now() - firstStat.mtimeMs > staleMs) {
          // Confirm the heartbeat did not advance before removing a lock that
          // looked abandoned. Rename makes a single winner visible.
          await delay(Math.min(50, Math.max(5, Math.floor(heartbeatMs / 4))));
          const secondStat = await fs.stat(lockFile);
          const secondOwner = JSON.parse(await fs.readFile(lockFile, "utf8")).owner;
          if (secondStat.mtimeMs !== firstStat.mtimeMs
            || secondStat.dev !== firstStat.dev
            || secondStat.ino !== firstStat.ino
            || secondOwner !== firstOwner) continue;
          const staleFile = `${lockFile}.stale-${owner}`;
          await fs.rename(lockFile, staleFile);
          const movedStat = await fs.stat(staleFile);
          const movedOwner = JSON.parse(await fs.readFile(staleFile, "utf8")).owner;
          if (movedStat.dev !== firstStat.dev || movedStat.ino !== firstStat.ino || movedOwner !== firstOwner) {
            if (!await pathExists(lockFile)) await fs.rename(staleFile, lockFile);
            else await fs.rm(staleFile, { force: true });
            continue;
          }
          await fs.rm(staleFile, { force: true });
          continue;
        }
      } catch (lockError) {
        if (lockError?.code === "ENOENT") continue;
        if (Date.now() >= deadline) {
          throw new Error(t("postinstall.lock_recovery_failed", {
            message: lockError instanceof Error ? lockError.message : String(lockError)
          }));
        }
        await delay(Math.min(1_000, Math.max(10, Math.floor(waitMs / 10))));
        continue;
      }
      if (Date.now() >= deadline) throw new Error(t("postinstall.lock_held", { seconds: Math.ceil(waitMs / 1000) }));
      await delay(Math.min(1_000, Math.max(10, Math.floor(waitMs / 10))));
    }
  }
}

async function releaseInstallLock(lock) {
  if (!lock) return;
  clearInterval(lock.heartbeat);
  try {
    const current = JSON.parse(await fs.readFile(lock.file, "utf8"));
    if (current.owner !== lock.owner) return;
    const releasedFile = `${lock.file}.released-${lock.owner}`;
    await fs.rename(lock.file, releasedFile);
    try {
      const released = JSON.parse(await fs.readFile(releasedFile, "utf8"));
      if (released.owner !== lock.owner) {
        if (!await pathExists(lock.file)) await fs.rename(releasedFile, lock.file);
        return;
      }
    } catch {
      // File was already moved by this owner; clean up below.
    }
    await fs.rm(releasedFile, { force: true });
  } catch {
    // A missing or replaced lock must not delete another process's lock.
  }
}

async function replaceDirectoryWithRollback(source, destination) {
  const backup = `${destination}.backup-${process.pid}-${Date.now()}`;
  let movedPrevious = false;
  await fs.rm(backup, { recursive: true, force: true });
  try {
    if (await pathExists(destination)) {
      await fs.rename(destination, backup);
      movedPrevious = true;
    }
    await fs.rename(source, destination);
  } catch (error) {
    if (movedPrevious && !await pathExists(destination) && await pathExists(backup)) {
      await fs.rename(backup, destination);
    }
    throw error;
  }
  await fs.rm(backup, { recursive: true, force: true }).catch((error) => {
    console.warn(`[ibmi-docs] ${t("postinstall.backup_cleanup_failed", {
      backup,
      message: error instanceof Error ? error.message : String(error)
    })}`);
  });
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function assembleBundledSqliteAtomically(packDir) {
  const partsManifest = path.join(packDir, "ibmi-docs.sqlite.parts.json");
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(partsManifest, "utf8"));
  } catch {
    // Release assets already ship complete SQLite.
    await fs.access(path.join(packDir, "ibmi-docs.sqlite"));
    return;
  }
  if (!Array.isArray(manifest.parts) || !manifest.parts.length) {
    throw new Error(t("postinstall.pack_no_sqlite_parts"));
  }
  const destination = path.join(packDir, manifest.fileName || "ibmi-docs.sqlite");
  try {
    if (await sha256File(destination) === manifest.sha256) {
      console.log(`[ibmi-docs] ${t("postinstall.sqlite_already_verified")}`);
      return;
    }
  } catch {
    // File does not exist or is incomplete; rebuild next.
  }
  const temporary = `${destination}.assemble-${process.pid}-${Date.now()}`;
  await fs.rm(temporary, { force: true });
  try {
    for (const part of manifest.parts) {
      const partPath = path.join(packDir, part.name);
      const stat = await fs.stat(partPath);
      const hash = await sha256File(partPath);
      if (stat.size !== part.size || hash !== part.sha256) {
        throw new Error(t("postinstall.sqlite_part_altered", { name: part.name }));
      }
      await appendFile(partPath, temporary);
    }
    const assembledHash = await sha256File(temporary);
    if (assembledHash !== manifest.sha256) {
      throw new Error(t("postinstall.reconstructed_sqlite_sha_failed", { hash: assembledHash }));
    }
    await fs.rm(destination, { force: true });
    await fs.rename(temporary, destination);
    console.log(`[ibmi-docs] ${t("postinstall.sqlite_reconstructed")}`);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

async function installModelAtomically(source, destination, expectedSha256, label) {
  const manifest = JSON.parse(await fs.readFile(path.join(source, "model-manifest.json"), "utf8"));
  if (manifest.onnxSha256 !== expectedSha256) throw new Error(t("postinstall.model_manifest_mismatch", { label }));
  const parts = Array.isArray(manifest.onnxParts) ? manifest.onnxParts : [];
  if (!parts.length) throw new Error(t("postinstall.model_no_onnx_parts"));
  for (const part of parts) {
    const actualHash = await sha256File(path.join(source, "onnx", part.name));
    if (actualHash !== part.sha256) throw new Error(t("postinstall.onnx_part_altered", { name: part.name }));
  }
  try {
    if (await sha256File(path.join(destination, "onnx", "model_quantized.onnx")) === expectedSha256) {
      // A release may fix tokenizer/config without changing ONNX weights.
      // Syncing these files avoids keeping stale metadata on update.
      await syncModelMetadata(source, destination);
      return;
    }
  } catch {
    // Installation does not exist or is incomplete; replace next.
  }
  const temporary = `${destination}.install-${process.pid}-${Date.now()}`;
  await fs.rm(temporary, { recursive: true, force: true });
  try {
    await fs.cp(source, temporary, { recursive: true, force: true });
    const assembledModel = path.join(temporary, "onnx", "model_quantized.onnx");
    await fs.rm(assembledModel, { force: true });
    for (const part of parts) {
      await appendFile(path.join(temporary, "onnx", part.name), assembledModel);
    }
    const assembledHash = await sha256File(assembledModel);
    if (assembledHash !== expectedSha256) {
      throw new Error(t("postinstall.reconstructed_onnx_sha_failed", { label, hash: assembledHash }));
    }
    for (const part of parts) await fs.rm(path.join(temporary, "onnx", part.name), { force: true });
    await replaceDirectoryWithRollback(temporary, destination);
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

async function syncModelMetadata(source, destination) {
  await fs.mkdir(destination, { recursive: true });
  const entries = await fs.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    await fs.copyFile(path.join(source, entry.name), path.join(destination, entry.name));
  }
}

async function installQueryHeadAtomically(source, destination, expectedSha256) {
  try {
    if (await sha256File(path.join(destination, "neural-query-head.f32")) === expectedSha256) {
      await fs.copyFile(
        path.join(source, "model-manifest.json"),
        path.join(destination, "model-manifest.json")
      );
      return;
    }
  } catch {
    // Missing or incomplete; replace atomically.
  }
  const temporary = `${destination}.install-${process.pid}-${Date.now()}`;
  await fs.rm(temporary, { recursive: true, force: true });
  try {
    await fs.cp(source, temporary, { recursive: true, force: true });
    const actualSha = await sha256File(path.join(temporary, "neural-query-head.f32"));
    if (actualSha !== expectedSha256) {
      throw new Error(t("postinstall.query_head_sha_failed", { hash: actualSha }));
    }
    await replaceDirectoryWithRollback(temporary, destination);
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

async function appendFile(source, destination) {
  return new Promise((resolve, reject) => {
    const input = createReadStream(source);
    const output = createWriteStream(destination, { flags: "a" });
    input.on("error", reject);
    output.on("error", reject);
    output.on("finish", resolve);
    input.pipe(output);
  });
}

async function sha256File(file) {
  return new Promise((resolve, reject) => {
    const digest = crypto.createHash("sha256");
    const stream = createReadStream(file);
    stream.on("error", reject);
    stream.on("data", (chunk) => digest.update(chunk));
    stream.on("end", () => resolve(digest.digest("hex")));
  });
}

if (require.main === module) {
  main().catch((error) => {
    const message = error instanceof Error ? error.stack || error.message : String(error);
    console.error(`[ibmi-docs] ${t("postinstall.fatal_prefix", { message })}`);
    console.error(`[ibmi-docs] ${t("postinstall.fatal_hint_release")}`);
    console.error(`[ibmi-docs] ${t("postinstall.fatal_hint_skip_models")}`);
    process.exit(1);
  });
}

// Limited exports for installer regression tests. npm still runs the file
// directly, so the postinstall flow is unchanged.
module.exports = {
  acquireInstallLock,
  releaseInstallLock,
  sha256NormalizedTree,
  validatePackIntegrity
};
