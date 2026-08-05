import { describe, expect, it } from "vitest";
import { extractDocumentContent, inferCategory } from "../src/util/html.js";
import { createServer } from "../src/server.js";
import { loadPackageVersion } from "../src/util/packageVersion.js";
import { buildEmbeddingChunkBodies } from "../src/ingest/packBuilder.js";
import fs from "node:fs";

// Regression: help HTML includes Eclipse scripts/frames, but the corpus must keep useful text.
describe("document normalization", () => {
  it("extracts title, version, and strips scripts", () => {
    const html = `<html lang="en-us"><head><meta name="DC.title" content="ILE RPG Reference"><meta name="version" content="7.6"></head><body><script>alert(1)</script><h1>ILE RPG Reference</h1><p>CRTRPGMOD creates modules.</p></body></html>`;
    const doc = extractDocumentContent(html);
    expect(doc.title).toBe("ILE RPG Reference");
    expect(doc.version).toBe("7.6");
    expect(doc.text).toContain("CRTRPGMOD creates modules");
    expect(doc.text).not.toContain("alert");
  });

  it("classifies IBM i documents by technical category", () => {
    expect(inferCategory({ title: "RNF5393", text: "Compiler diagnostic message" })).toBe("mensajes-rnf");
    expect(inferCategory({ title: "Control language", text: "CLLE command" })).toBe("cl-clle");
    expect(inferCategory({ title: "DDS physical file", text: "PF LF" })).toBe("dds");
  });

  it("preserves useful structure from tables, lists, and code blocks", () => {
    const html = `
      <html><head><meta name="DC.title" content="CRTRPGMOD Command"></head>
      <body>
        <h1>CRTRPGMOD Command</h1>
        <p>Creates an RPG module.</p>
        <table><tr><th>Parameter</th><th>Description</th></tr><tr><td>SRCFILE</td><td>Source file</td></tr></table>
        <ul><li>Use DBGVIEW for debugging.</li></ul>
        <pre>CRTRPGMOD MODULE(MYLIB/HELLO) SRCFILE(MYLIB/QRPGLESRC)</pre>
      </body></html>`;
    const doc = extractDocumentContent(html);

    expect(doc.text).toContain("Parameter | Description");
    expect(doc.text).toContain("SRCFILE | Source file");
    expect(doc.text).toContain("- Use DBGVIEW for debugging.");
    expect(doc.text).toContain("CRTRPGMOD MODULE(MYLIB/HELLO)");
  });

  it("creates atomic chunks for documentary index entries", () => {
    const text = [
      "CL command finder",
      "",
      "STRQRY (Start Query) command",
      "",
      "STRRLU (Start Report Layout Utility) command",
      "",
      "STRSEU (Start Source Entry Utility) command",
      "",
      "Abbreviations",
      "",
      "RLU",
      "report layout utility"
    ].join("\n");

    const chunks = buildEmbeddingChunkBodies(text, 3200);

    expect(chunks).toContain("STRRLU (Start Report Layout Utility) command");
    expect(chunks).toContain("RLU report layout utility");
  });

  it("does not generate passages larger than the Transformer can represent", () => {
    const oversizedTable = Array.from({ length: 120 }, (_, index) =>
      `PARAM${index} | Description for parameter ${index} with choices and operational notes.`
    ).join("\n");
    const chunks = buildEmbeddingChunkBodies(oversizedTable, 600, { atomicEntries: false });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 600)).toBe(true);
    expect(chunks.join("\n")).toContain("PARAM119");
  });
});

describe("anti RDi runtime dependency", () => {
  it("runtime server does not contain a temporary local endpoint", () => {
    const server = fs.readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
    expect(server).not.toContain("52070");
    expect(server).not.toContain("export-rdi");
  });

  it("documentary runtime does not reintroduce classifiers, presets, or non-neural rescues", () => {
    const runtimeSource = [
      fs.readFileSync(new URL("../src/server.ts", import.meta.url), "utf8"),
      fs.readFileSync(new URL("../src/cli.ts", import.meta.url), "utf8"),
      fs.readFileSync(new URL("../src/repository/CorpusRepository.ts", import.meta.url), "utf8"),
      fs.readFileSync(new URL("../src/repository/neuralEmbeddings.ts", import.meta.url), "utf8")
    ].join("\n");

    expect(fs.existsSync(new URL("../src/repository/semanticVector.ts", import.meta.url))).toBe(false);
    expect(runtimeSource).not.toMatch(/\b(fallback|legacy|FTS)\b/i);
    expect(runtimeSource).not.toMatch(/classifyAssistIntentNeural|NeuralAssistIntentProfile|neuralIntentClassifier|PROTOTYPES|SEMANTIC_EXPANSIONS|CONCEPT_RULES|CATEGORY_CONCEPTS|IBM_I_COMMAND_ALIASES|semanticQueryExpansions|LANGUAGE_PRESETS|resolvePreset|buildAssistIntentProfile|extractSemanticEntityAnchors|inferAssistAxisForQuery|classifyResolveIntent|semanticVector/);
  });

  it("distributable data pack does not publish bootstrap loopback URLs", () => {
    const manifestUrl = new URL("../data/pack/manifest.json", import.meta.url);
    if (!fs.existsSync(manifestUrl)) return;
    const manifest = fs.readFileSync(manifestUrl, "utf8");
    // Reject real loopback endpoints. Do not search for loose digits:
    // a SHA-256 may contain "52070" by chance without representing a URL.
    expect(manifest).not.toMatch(/https?:\/\/(?:127\.0\.0\.1|localhost)(?::52070)?(?:[/?#]|$)/i);
    expect(manifest).toContain("rdi-help-bootstrap://local-export");
  });

  it("npm bins point to the real TypeScript output", () => {
    const packageJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      bin: Record<string, string>;
    };
    expect(packageJson.bin["ibmi-docs-mcp"].replace(/^\.\//, "")).toBe("dist/src/server.js");
    expect(packageJson.bin["ibmi-docs"].replace(/^\.\//, "")).toBe("dist/src/cli.js");
  });

  it("runtime reports the real package version, not an obsolete literal", () => {
    const packageJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    expect(loadPackageVersion()).toBe(packageJson.version);

    const server = fs.readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
    expect(server).not.toContain('version: "0.6.0"');
  });

  it("keeps the package synchronized with an internally coherent asset manifest", () => {
    const packageJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    const runtimeAssets = JSON.parse(
      fs.readFileSync(new URL("../runtime-assets.json", import.meta.url), "utf8")
    ) as {
      packageVersion: string;
      releaseTag: string;
      checks: { sqliteSha256: string; normalizedTreeSha256: string };
      assets: Record<string, { fileName: string; url: string }>;
    };

    expect(runtimeAssets.packageVersion).toBe(packageJson.version);
    expect(runtimeAssets.checks.sqliteSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(runtimeAssets.checks.normalizedTreeSha256).toMatch(/^[a-f0-9]{64}$/);
    for (const asset of Object.values(runtimeAssets.assets)) {
      // Models and corpus are immutable: a new version may reuse
      // a previous release, but must never point to a contradictory path or name.
      expect(asset.url).toContain(`/releases/download/${runtimeAssets.releaseTag}/`);
      expect(new URL(asset.url).pathname.endsWith(`/${asset.fileName}`)).toBe(true);
    }
  });

  it("does not expose maintenance or sync tools in user runtime", () => {
    const previousAllowNetworkSync = process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC;
    const previousToolProfile = process.env.IBMI_DOCS_TOOL_PROFILE;
    delete process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC;
    delete process.env.IBMI_DOCS_TOOL_PROFILE;
    try {
      const server = createServer() as unknown as { _registeredTools: Record<string, unknown> };
      const tools = Object.keys(server._registeredTools);

      expect(tools).toContain("ibmi_docs_assist");
      expect(tools).not.toContain("ibmi_docs_diagnostics");
      expect(tools).not.toContain("ibmi_docs_categories");
      expect(tools).not.toContain("ibmi_docs_context");
      expect(tools).not.toContain("ibmi_docs_search");
      expect(tools).not.toContain("ibmi_docs_read");
      expect(tools).not.toContain("ibmi_docs_sync");
      expect(tools).toEqual(["ibmi_docs_assist"]);
    } finally {
      if (previousAllowNetworkSync === undefined) delete process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC;
      else process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC = previousAllowNetworkSync;
      if (previousToolProfile === undefined) delete process.env.IBMI_DOCS_TOOL_PROFILE;
      else process.env.IBMI_DOCS_TOOL_PROFILE = previousToolProfile;
    }
  });

  it("exposes advanced tools when the operator uses the full profile", () => {
    const previousToolProfile = process.env.IBMI_DOCS_TOOL_PROFILE;
    process.env.IBMI_DOCS_TOOL_PROFILE = "full";
    try {
      const server = createServer() as unknown as { _registeredTools: Record<string, unknown> };
      const tools = Object.keys(server._registeredTools);

      expect(tools).toContain("ibmi_docs_assist");
      expect(tools).toContain("ibmi_docs_context");
      expect(tools).toContain("ibmi_docs_resolve");
      expect(tools).toContain("ibmi_docs_search");
      expect(tools).toContain("ibmi_docs_read");
      expect(tools).toContain("ibmi_docs_sections");
      expect(tools).not.toContain("ibmi_docs_sync");
    } finally {
      if (previousToolProfile === undefined) delete process.env.IBMI_DOCS_TOOL_PROFILE;
      else process.env.IBMI_DOCS_TOOL_PROFILE = previousToolProfile;
    }
  });

  it("exposes ibmi_docs_sync only when the operator enables full profile and network sync", () => {
    const previousAllowNetworkSync = process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC;
    const previousToolProfile = process.env.IBMI_DOCS_TOOL_PROFILE;
    process.env.IBMI_DOCS_TOOL_PROFILE = "full";
    process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC = "1";
    try {
      const server = createServer() as unknown as { _registeredTools: Record<string, unknown> };
      expect(Object.keys(server._registeredTools)).toContain("ibmi_docs_sync");
    } finally {
      if (previousAllowNetworkSync === undefined) delete process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC;
      else process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC = previousAllowNetworkSync;
      if (previousToolProfile === undefined) delete process.env.IBMI_DOCS_TOOL_PROFILE;
      else process.env.IBMI_DOCS_TOOL_PROFILE = previousToolProfile;
    }
  });

  it("does not expose sync even with network enabled if the profile remains agent", () => {
    const previousAllowNetworkSync = process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC;
    const previousToolProfile = process.env.IBMI_DOCS_TOOL_PROFILE;
    process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC = "1";
    delete process.env.IBMI_DOCS_TOOL_PROFILE;
    try {
      const server = createServer() as unknown as { _registeredTools: Record<string, unknown> };
      expect(Object.keys(server._registeredTools)).not.toContain("ibmi_docs_sync");
    } finally {
      if (previousAllowNetworkSync === undefined) delete process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC;
      else process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC = previousAllowNetworkSync;
      if (previousToolProfile === undefined) delete process.env.IBMI_DOCS_TOOL_PROFILE;
      else process.env.IBMI_DOCS_TOOL_PROFILE = previousToolProfile;
    }
  });
});

describe("development question dataset", () => {
  it("keeps an auditable, safe registry for Q&A sources", () => {
    const registry = JSON.parse(fs.readFileSync(new URL("./fixtures/question-bank.sources.json", import.meta.url), "utf8")) as {
      sources: Array<{
        id?: string;
        kind?: string;
        licenseStatus?: string;
        licenseNote?: string;
        redistributable?: boolean;
        devOnly?: boolean;
        urls?: string[];
        path?: string;
        site?: string;
        tags?: string[];
        searchQueries?: string[];
      }>;
    };

    expect(Array.isArray(registry.sources)).toBe(true);
    expect(registry.sources.length).toBeGreaterThanOrEqual(10);
    for (const source of registry.sources) {
      expect(source.id).toBeTruthy();
      expect(["web", "pdf", "fixture", "stackexchange", "allinterview"]).toContain(source.kind);
      expect(source.licenseStatus).toBeTruthy();
      expect(source.licenseNote).toBeTruthy();
      if (source.kind === "stackexchange") {
        expect(source.site).toBeTruthy();
        expect((source.tags?.length ?? 0) + (source.searchQueries?.length ?? 0)).toBeGreaterThan(0);
      } else {
        expect(source.urls?.length || source.path).toBeTruthy();
      }
      if (source.licenseStatus === "unknown") {
        expect(source.devOnly).toBe(true);
        expect(source.redistributable).not.toBe(true);
      }
    }
  });

  it("keeps the curated IBMiSkills cache as a reproducible fixture", () => {
    const cache = JSON.parse(fs.readFileSync(new URL("./fixtures/dev-question-bank.ibmiskills-cache.json", import.meta.url), "utf8")) as Array<{
      question?: string;
      expectedAnswerSummary?: string;
      extraction?: { sourceKind?: string };
    }>;

    expect(cache.length).toBeGreaterThanOrEqual(250);
    expect(cache.every((item) => item.question && item.expectedAnswerSummary)).toBe(true);
    expect(cache.every((item) => item.extraction?.sourceKind === "ibmiskills-web")).toBe(true);
  });
});
