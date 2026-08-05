import fs from "node:fs/promises";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { installDataPack, lintContribution, verifyDataPack } from "../src/pack/dataPack.js";
import { assembleSqliteFromParts, splitSqliteForDistribution } from "../src/pack/sqliteParts.js";
import { resolvePackDir } from "../src/util/paths.js";
import type { CorpusManifest, DocumentRecord } from "../src/types.js";

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

function sampleDocument(id: string): DocumentRecord {
  return {
    id,
    sourceKind: "manual-pack",
    sourceId: "test",
    originalUrl: `https://example.test/${id}`,
    canonicalUrl: `https://example.test/${id}`,
    title: `Document ${id}`,
    breadcrumbs: ["IBM i", "Testing"],
    product: "IBM i",
    version: "7.6",
    language: "en-us",
    category: "ibm-i-general",
    rawHtmlPath: "raw/doc.html",
    normalizedTextPath: "normalized/doc.txt",
    sha256: "abc",
    textLength: 42,
    collectedAt: new Date(0).toISOString()
  };
}

async function createValidPack(root: string, id = "doc-1"): Promise<CorpusManifest> {
  const doc = sampleDocument(id);
  const manifest: CorpusManifest = {
    schemaVersion: 1,
    corpusVersion: `test-${id}`,
    generatedAt: new Date(0).toISOString(),
    description: "Minimal pack for tests.",
    sources: [{
      id: "test",
      kind: "manual-pack",
      name: "Test",
      baseUrl: "https://example.test",
      exportedAt: new Date(0).toISOString(),
      documentCount: 1,
      failedCount: 0,
      notes: []
    }],
    documents: [doc],
    coverage: { documentCount: 1 }
  };
  await fs.mkdir(path.join(root, "raw"), { recursive: true });
  await fs.mkdir(path.join(root, "normalized"), { recursive: true });
  await fs.writeFile(path.join(root, doc.rawHtmlPath), "<h1>Document</h1>", "utf8");
  await fs.writeFile(path.join(root, doc.normalizedTextPath), "Test document", "utf8");
  await fs.writeFile(path.join(root, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

  const db = new Database(path.join(root, "ibmi-docs.sqlite"));
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE documents (id TEXT PRIMARY KEY, normalized_text_path TEXT NOT NULL);
    CREATE TABLE chunks (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT, chunk_index INTEGER, title TEXT, body TEXT, token_hint INTEGER);
    CREATE TABLE chunk_vectors (chunk_id INTEGER PRIMARY KEY, document_id TEXT, dimensions INTEGER, vector BLOB);
    CREATE TABLE document_vectors (document_id TEXT PRIMARY KEY, dimensions INTEGER, vector BLOB);
    CREATE TABLE document_sections (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT, section_index INTEGER, kind TEXT, title TEXT, body TEXT, start_line INTEGER, end_line INTEGER);
    INSERT INTO meta(key, value) VALUES ('manifest', '${JSON.stringify(manifest).replace(/'/g, "''")}');
    INSERT INTO documents(id, normalized_text_path) VALUES ('${id}', '${doc.normalizedTextPath}');
    INSERT INTO chunks(id, document_id, chunk_index, title, body, token_hint) VALUES (1, '${id}', 0, 'Document', 'Test document', 3);
    INSERT INTO chunk_vectors(chunk_id, document_id, dimensions, vector) VALUES (1, '${id}', 1, X'0000803F');
    INSERT INTO document_vectors(document_id, dimensions, vector) VALUES ('${id}', 1, X'0000803F');
  `);
  db.close();
  return manifest;
}

describe("data pack resolution and integrity", () => {
  it("splits and reassembles SQLite with integrity verification", async () => {
    const root = await tempDir("ibmi-pack-parts-");
    const sqlitePath = path.join(root, "ibmi-docs.sqlite");
    const original = Buffer.alloc(2_500_000);
    for (let index = 0; index < original.length; index += 1) original[index] = index % 251;
    await fs.writeFile(sqlitePath, original);

    const manifest = await splitSqliteForDistribution(sqlitePath, 1024 * 1024);
    expect(manifest.parts).toHaveLength(3);
    expect(manifest.parts.every((part) => part.size <= 1024 * 1024)).toBe(true);
    await fs.rm(sqlitePath);
    await assembleSqliteFromParts(root);

    expect(await fs.readFile(sqlitePath)).toEqual(original);
  });

  it("distinguishes explicit --pack and rejects invalid forced paths", async () => {
    const pack = await tempDir("ibmi-pack-valid-");
    await fs.writeFile(path.join(pack, "manifest.json"), "{}", "utf8");
    await fs.writeFile(path.join(pack, "ibmi-docs.sqlite"), "", "utf8");

    const resolution = resolvePackDir(import.meta.url, pack);
    expect(resolution.source).toBe("explicit");
    expect(resolution.packDir).toBe(path.resolve(pack));

    const invalid = await tempDir("ibmi-pack-invalid-");
    expect(() => resolvePackDir(import.meta.url, invalid)).toThrow(/explicit --pack path|Missing/i);
  });

  it("detects corrupt SQLite and manifest paths outside the pack", async () => {
    const corrupt = await tempDir("ibmi-pack-corrupt-");
    await fs.mkdir(path.join(corrupt, "raw"), { recursive: true });
    await fs.mkdir(path.join(corrupt, "normalized"), { recursive: true });
    const doc = { ...sampleDocument("escape"), rawHtmlPath: "../escape.html" };
    await fs.writeFile(path.join(corrupt, "normalized", "doc.txt"), "text", "utf8");
    await fs.writeFile(path.join(corrupt, "manifest.json"), JSON.stringify({
      corpusVersion: "bad",
      generatedAt: new Date(0).toISOString(),
      documents: [doc]
    }), "utf8");
    await fs.writeFile(path.join(corrupt, "ibmi-docs.sqlite"), "", "utf8");

    const result = await verifyDataPack(corrupt);
    expect(result.ok).toBe(false);
    expect(result.issues.join("\n")).toMatch(/Invalid path|Invalid SQLite|SQLite missing required table/i);
  });

  it("installs atomically and removes leftovers from the previous pack", async () => {
    const sourceA = await tempDir("ibmi-pack-a-");
    const sourceB = await tempDir("ibmi-pack-b-");
    const targetParent = await tempDir("ibmi-pack-target-");
    const target = path.join(targetParent, "pack");
    await createValidPack(sourceA, "doc-a");
    await createValidPack(sourceB, "doc-b");

    await installDataPack({ from: sourceA, outDir: target });
    await fs.writeFile(path.join(target, "raw", "stale.html"), "stale", "utf8");
    expect(fsSync.existsSync(path.join(target, "raw", "stale.html"))).toBe(true);

    await installDataPack({ from: sourceB, outDir: target });
    const verification = await verifyDataPack(target);
    expect(verification.ok).toBe(true);
    expect(verification.corpusVersion).toBe("test-doc-b");
    expect(fsSync.existsSync(path.join(target, "raw", "stale.html"))).toBe(false);
  });

  it("rejects SQLite normalized_text_path that tries to escape the pack", async () => {
    const pack = await tempDir("ibmi-pack-db-traversal-");
    await createValidPack(pack, "doc-traversal");
    const db = new Database(path.join(pack, "ibmi-docs.sqlite"));
    const externalName = `${path.basename(pack)}-secret.txt`;
    db.prepare("UPDATE documents SET normalized_text_path = ? WHERE id = ?")
      .run(`../${externalName}`, "doc-traversal");
    db.close();
    const externalFile = path.join(path.dirname(pack), externalName);
    tempRoots.push(externalFile);
    await fs.writeFile(externalFile, "must not be readable", "utf8");

    const verification = await verifyDataPack(pack);
    expect(verification.ok).toBe(false);
    expect(verification.issues.join("\n")).toMatch(/Invalid normalized path|outside allowed directory/i);
  });

  it("rejects a directory used as normalized_text_path", async () => {
    const pack = await tempDir("ibmi-pack-db-directory-");
    await createValidPack(pack, "doc-directory");
    const db = new Database(path.join(pack, "ibmi-docs.sqlite"));
    db.prepare("UPDATE documents SET normalized_text_path = ? WHERE id = ?")
      .run("normalized", "doc-directory");
    db.close();

    const verification = await verifyDataPack(pack);
    expect(verification.ok).toBe(false);
    expect(verification.issues.join("\n")).toMatch(/not a regular file/i);
  });

  it("validates a runtime pack without raw HTML when it keeps SQLite and normalized text", async () => {
    const pack = await tempDir("ibmi-pack-runtime-");
    await createValidPack(pack, "doc-runtime");
    await fs.rm(path.join(pack, "raw"), { recursive: true, force: true });

    const verification = await verifyDataPack(pack);
    expect(verification.ok).toBe(true);
  });

  it("does not confuse a hash containing 52070 with a local endpoint", async () => {
    const pack = await tempDir("ibmi-pack-hash-");
    const manifest = await createValidPack(pack, "doc-hash");
    manifest.documents[0].sha256 = "8dd93ab1aba52070d16ec1f2ca1d47026b644915424c61aa29bf8436fbef3570";
    await fs.writeFile(path.join(pack, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

    const result = await lintContribution(pack);
    expect(result.ok).toBe(true);
    expect(result.issues).not.toContain("Do not include local/RDi endpoints in redistributable contributions.");
    const verification = await verifyDataPack(pack);
    expect(verification.ok).toBe(true);
    expect(verification.issues).not.toContain("Manifest contains temporary loopback/RDi references unsuitable for runtime.");
  });

  it("rejects a document URL that keeps the temporary RDi endpoint", async () => {
    const pack = await tempDir("ibmi-pack-loopback-");
    const manifest = await createValidPack(pack, "doc-loopback");
    manifest.documents[0].originalUrl = "http://127.0.0.1:52070/help/topic.html";
    await fs.writeFile(path.join(pack, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

    const result = await lintContribution(pack);
    expect(result.ok).toBe(false);
    expect(result.issues).toContain("Do not include local/RDi endpoints in redistributable contributions.");
  });
});
