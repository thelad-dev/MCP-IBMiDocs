#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { CorpusRepository } from "./repository/CorpusRepository.js";
import { syncIbmDocs } from "./ingest/ibmDocsCrawler.js";
import { buildDataPack } from "./ingest/packBuilder.js";
import { loadPackageVersion } from "./util/packageVersion.js";
import { resolvePackDir } from "./util/paths.js";
import {
  MAX_CODE_CHARS,
  MAX_DOCUMENT_ID_CHARS,
  MAX_LABEL_CHARS,
  MAX_NOTES_CHARS,
  MAX_QUESTION_CHARS,
  MAX_VERSION_ITEMS
} from "./util/inputLimits.js";

const moduleFile = fileURLToPath(import.meta.url);
const packResolution = resolvePackDir(import.meta.url);
const packDir = packResolution.packDir;

// The same limits are published in JSON Schema and validated again in the
// repository. They protect both MCP clients and TypeScript consumers.
const questionSchema = z.string().trim().min(1).max(MAX_QUESTION_CHARS);
const optionalCodeSchema = z.string().max(MAX_CODE_CHARS).optional();
const codeSchema = z.string().min(1).max(MAX_CODE_CHARS);
const labelSchema = z.string().trim().min(1).max(MAX_LABEL_CHARS);
const optionalLabelSchema = z.string().trim().max(MAX_LABEL_CHARS).optional();
const documentIdSchema = z.string().trim().min(1).max(MAX_DOCUMENT_ID_CHARS);

type McpToolProfile = "agent" | "standard" | "full" | "maintainer";

const AGENT_PROFILE_TOOLS = new Set([
  "ibmi_docs_assist"
]);

const STANDARD_PROFILE_TOOLS = new Set([
  ...AGENT_PROFILE_TOOLS,
  "ibmi_docs_resolve",
  "ibmi_docs_answer",
  "ibmi_docs_context",
  "ibmi_docs_compile_guidance",
  "ibmi_docs_explain_message",
  "ibmi_docs_compare_versions",
  "ibmi_docs_validate_code_context"
]);

function resolveMcpToolProfile(): McpToolProfile {
  const rawProfile = String(process.env.IBMI_DOCS_TOOL_PROFILE ?? "agent").trim().toLowerCase();
  if (rawProfile === "standard" || rawProfile === "full" || rawProfile === "maintainer") {
    return rawProfile;
  }
  return "agent";
}

function shouldRegisterMcpTool(name: string, profile: McpToolProfile): boolean {
  // Sync is explicit maintenance: neither the agent profile nor an isolated network
  // variable should expose it to the user agent. Prevents the agent from blocking on
  // operational tools when it only needed documentation.
  if (name === "ibmi_docs_sync") {
    return process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC === "1" && (profile === "full" || profile === "maintainer");
  }

  if (profile === "agent") return AGENT_PROFILE_TOOLS.has(name);
  if (profile === "standard") return STANDARD_PROFILE_TOOLS.has(name);
  return true;
}

function createRepository(): CorpusRepository {
  return new CorpusRepository(packDir);
}

function withRepository<T>(callback: (repo: CorpusRepository) => T): T {
  const repo = createRepository();
  try {
    return callback(repo);
  } finally {
    repo.close();
  }
}

async function withRepositoryAsync<T>(callback: (repo: CorpusRepository) => Promise<T>): Promise<T> {
  const repo = createRepository();
  try {
    return await callback(repo);
  } finally {
    repo.close();
  }
}

export function createServer(): McpServer {
  const toolProfile = resolveMcpToolProfile();
  const isAgentProfile = toolProfile === "agent";
  const server = new McpServer(
    { name: "ibmi-docs-mcp", version: loadPackageVersion(import.meta.url) },
    {
      instructions:
        (isAgentProfile
          ? [
              "Use ibmi_docs_assist for any IBM i/AS400, RPGLE, SQLRPGLE, CLLE, DDS, COBOL, Db2 for i, command, or message task.",
              "Pass the full request and, when available, code, language, and version.",
              "The tool performs all retrieval internally and returns only the final answer; do not request indexes, scores, plans, IDs, or sub-tools."
            ]
          : [
              "Use ibmi_docs_assist as the primary entry point for IBM i queries.",
              `Active MCP profile: ${toolProfile}. Additional tools are for audit or explicit maintenance.`,
              "High-level tools return a clean final answer; telemetry is available only through diagnostic tools.",
              "Runtime does not depend on RDi or Eclipse Help and never queries the local bootstrap endpoint."
            ]).join(" ")
    }
  );

  const registerTool = ((name: string, config: any, handler: any) => {
    if (shouldRegisterMcpTool(name, toolProfile)) server.registerTool(name, config, handler);
  }) as McpServer["registerTool"];

  registerTool(
    "ibmi_docs_assist",
    {
      title: "IBM i one-shot assistant",
      description: "Answer the full task using local IBM i documentation. Returns only the final answer; all search, read, and validation happens internally.",
      inputSchema: isAgentProfile
        ? z.object({
            question: questionSchema.describe("Complete IBM i/AS400 question or task."),
            code: optionalCodeSchema.describe("Related code, if any."),
            language: optionalLabelSchema.describe("Language or technology, if known."),
            version: optionalLabelSchema.describe("Preferred IBM i version, if applicable.")
          })
        : z.object({
            question: questionSchema.describe("User's complete IBM i/AS400 question or task."),
            language: optionalLabelSchema.describe("Language or technology: RPGLE, SQLRPGLE, CLLE, DDS, COBOL."),
            version: optionalLabelSchema.describe("Preferred IBM i version, for example 7.5 or 7.6."),
            category: optionalLabelSchema.describe("Optional corpus category."),
            code: optionalCodeSchema.describe("Optional code for documentary validation."),
            depth: z.enum(["concise", "standard", "deep"]).optional().describe("Answer detail level."),
            limit: z.number().int().min(1).max(12).optional()
          }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      return executeAssistTool(input);
    }
  );

  registerTool(
    "ibmi_docs_resolve",
    {
      title: "Resolve IBM i query with agent workflow",
      description: "Agent compatibility: routes the full query to the ibmi_docs_assist neural orchestrator. Returns a self-contained answer; does not require additional calls.",
      inputSchema: z.object({
        question: questionSchema.describe("User's complete IBM i/AS400 query."),
        language: optionalLabelSchema.describe("Language or technology: RPGLE, SQLRPGLE, CLLE, DDS, COBOL."),
        version: optionalLabelSchema.describe("Preferred IBM i version, for example 7.5 or 7.6."),
        category: optionalLabelSchema.describe("Optional corpus category."),
        code: optionalCodeSchema.describe("Code to validate against documentation when the query is review/correction."),
        limit: z.number().int().min(1).max(12).optional()
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      return executeAssistTool(input);
    }
  );

  registerTool(
    "ibmi_docs_search",
    {
      title: "Search IBM i documentation",
      description: "Discover candidate documents with local vector semantic retrieval and traceable evidence. Low level; for a final answer use ibmi_docs_assist, ibmi_docs_resolve, ibmi_docs_answer, or ibmi_docs_context.",
      inputSchema: z.object({
        query: questionSchema.describe("Technical query: CRTRPGMOD, RNF5393, CLLE, DDS PF, SQLRPGLE, etc."),
        version: optionalLabelSchema.describe("Optional IBM i version, for example 7.4, 7.5, or 7.6."),
        category: optionalLabelSchema.describe("Optional category: ile-rpg, cl-clle, dds, sql-db2-for-i, mensajes-rnf."),
        limit: z.number().int().min(1).max(50).optional(),
        autoRead: z.boolean().optional().describe("If true, attach full content when the result is strong."),
        includeSections: z.boolean().optional().describe("If true, add preview of detected sections.")
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async ({ query, version, category, limit, autoRead, includeSections }) => {
      const results = await withRepositoryAsync((repo) => repo.search({ query, version, category, limit, autoRead, includeSections }));
      return { content: [{ type: "text" as const, text: renderSearchResults(query, results) }], structuredContent: structured({ query, results }) };
    }
  );

  registerTool(
    "ibmi_docs_read",
    {
      title: "Read IBM i topic",
      description: "Read the full normalized content of a topic by ID. Useful for manual audit; high-level tools already perform this read internally when needed.",
      inputSchema: z.object({ id: documentIdSchema.describe("Document ID returned by ibmi_docs_search.") }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async ({ id }) => {
      const result = withRepository((repo) => repo.read(id));
      if (!result) return { content: [{ type: "text" as const, text: `Topic not found: ${id}.` }], isError: true };
      return { content: [{ type: "text" as const, text: renderReadResult(result) }], structuredContent: structured({ result }) };
    }
  );

  registerTool(
    "ibmi_docs_sections",
    {
      title: "IBM i topic sections",
      description: "Extract structural sections from the topic: syntax, parameters, examples, notes, messages, and references.",
      inputSchema: z.object({ id: documentIdSchema.describe("Document ID returned by ibmi_docs_search.") }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async ({ id }) => {
      const result = withRepository((repo) => repo.sections(id));
      if (!result.topic) return { content: [{ type: "text" as const, text: `Topic not found: ${id}.` }], isError: true };
      return { content: [{ type: "text" as const, text: renderSections(result) }], structuredContent: structured(result) };
    }
  );

  registerTool(
    "ibmi_docs_answer",
    {
      title: "Answer IBM i query",
      description: "Advanced alias of ibmi_docs_assist: returns only the final technical answer.",
      inputSchema: z.object({
        question: questionSchema,
        language: optionalLabelSchema,
        version: optionalLabelSchema,
        category: optionalLabelSchema,
        limit: z.number().int().min(1).max(10).optional()
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      return executeAssistTool(input);
    }
  );

  registerTool(
    "ibmi_docs_context",
    {
      title: "Resolve IBM i context",
      description: "Advanced alias of ibmi_docs_assist: processes the full task and returns only the final technical answer.",
      inputSchema: z.object({
        task: questionSchema.describe("User task: create RPG program, fix RNFxxxx, write CLLE, etc."),
        language: optionalLabelSchema.describe("Language or technology: RPGLE, SQLRPGLE, CLLE, DDS, COBOL."),
        version: optionalLabelSchema.describe("Preferred IBM i version."),
        limit: z.number().int().min(1).max(20).optional()
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async ({ task, language, version, limit }) => {
      return executeAssistTool({ question: task, language, version, limit });
    }
  );

  registerTool(
    "ibmi_docs_compile_guidance",
    {
      title: "IBM i compilation guidance",
      description: "Recommend compilation commands and options for RPGLE, SQLRPGLE, CLLE, DDS, and COBOL with documentary evidence.",
      inputSchema: z.object({
        language: labelSchema,
        target: optionalLabelSchema,
        usesEmbeddedSql: z.boolean().optional(),
        usesCopybook: z.boolean().optional(),
        version: optionalLabelSchema,
        limit: z.number().int().min(1).max(20).optional()
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      return executeAssistTool({
        question: [
          `I need IBM i compilation guidance for ${input.language}.`,
          input.target ? `Target: ${input.target}.` : "",
          input.usesEmbeddedSql ? "Uses embedded SQL." : "",
          input.usesCopybook ? "Uses copybooks or /COPY /INCLUDE." : ""
        ].filter(Boolean).join(" "),
        language: input.language,
        version: input.version,
        limit: input.limit
      });
    }
  );

  registerTool(
    "ibmi_docs_explain_message",
    {
      title: "Explain IBM i message",
      description: "Search and summarize RNF/SQL/IBM i messages with recovery checklist and traceable evidence.",
      inputSchema: z.object({ messageId: z.string().trim().min(3).max(MAX_LABEL_CHARS), limit: z.number().int().min(1).max(20).optional() }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async ({ messageId, limit }) => {
      return executeAssistTool({
        question: `Diagnose IBM i message ${messageId} with specific documentary evidence.`,
        limit
      });
    }
  );

  registerTool(
    "ibmi_docs_related",
    {
      title: "Related IBM i documents",
      description: "Return version equivalents and neighbor documents for a located topic.",
      inputSchema: z.object({ id: documentIdSchema, limit: z.number().int().min(1).max(20).optional() }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async ({ id, limit }) => {
      const related = withRepository((repo) => repo.related(id, { limit }));
      return { content: [{ type: "text" as const, text: renderRelated(related) }], structuredContent: structured(related) };
    }
  );

  registerTool(
    "ibmi_docs_compare_versions",
    {
      title: "Compare IBM i versions",
      description: "Compare topic availability across IBM i 7.3, 7.4, 7.5, and 7.6.",
      inputSchema: z.object({
        query: questionSchema,
        versions: z.array(labelSchema).min(1).max(MAX_VERSION_ITEMS),
        category: optionalLabelSchema,
        limit: z.number().int().min(1).max(20).optional()
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      return executeAssistTool({
        question: `Compare IBM i documentation for '${input.query}' across versions ${input.versions.join(", ")}.`,
        version: input.versions[input.versions.length - 1],
        category: input.category,
        limit: input.limit
      });
    }
  );

  registerTool(
    "ibmi_docs_explain_ranking",
    {
      title: "Explain IBM i Docs ranking",
      description: "Explain available neural retrieval to debug searches. In the agent profile, ibmi_docs_assist is the recommended canonical entry point.",
      inputSchema: z.object({
        query: questionSchema,
        version: optionalLabelSchema,
        category: optionalLabelSchema,
        top: z.number().int().min(1).max(20).optional(),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      const explanation = await withRepositoryAsync((repo) => repo.explainRanking(input));
      return { content: [{ type: "text" as const, text: renderRankingExplanation(explanation) }], structuredContent: structured(explanation) };
    }
  );

  registerTool(
    "ibmi_docs_validate_code_context",
    {
      title: "Validate code against IBM i docs",
      description: "Detect signals in RPGLE/SQLRPGLE/CLLE/DDS code and return findings with documentary evidence.",
      inputSchema: z.object({
        language: labelSchema,
        code: codeSchema,
        limit: z.number().int().min(1).max(20).optional()
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      return executeAssistTool({
        question: `Validate this ${input.language} code against IBM i documentation and report actionable findings.`,
        language: input.language,
        code: input.code,
        limit: input.limit
      });
    }
  );

  registerTool(
    "ibmi_docs_categories",
    {
      title: "IBM i Docs categories",
      description: "List categories, versions, and sources available in the data pack.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async () => {
      const categories = withRepository((repo) => repo.categories());
      return { content: [{ type: "text" as const, text: JSON.stringify(categories, null, 2) }], structuredContent: structured(categories) };
    }
  );

  registerTool(
    "ibmi_docs_pack_diagnostics",
    {
      title: "Data pack integrity diagnostics",
      description: "Validate data pack integrity: missing files, long paths, anomalous versions, and counts.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async () => {
      const diagnostics = withRepository((repo) => repo.packDiagnostics());
      return { content: [{ type: "text" as const, text: JSON.stringify(diagnostics, null, 2) }], structuredContent: structured(diagnostics) };
    }
  );

  registerTool(
    "ibmi_docs_quality_report",
    {
      title: "IBM i corpus quality report",
      description: "Report short topics, duplicates, coverage, sparse categories, and recommendations for corpus contribution.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async () => {
      const report = withRepository((repo) => repo.qualityReport());
      return { content: [{ type: "text" as const, text: renderQualityReport(report) }], structuredContent: structured(report) };
    }
  );

  registerTool(
    "ibmi_docs_report_query",
    {
      title: "Report IBM i Docs search/ranking",
      description: "Generate a reproducible report to debug a bad search with evidence and issue-ready Markdown.",
      inputSchema: z.object({
        query: questionSchema,
        version: optionalLabelSchema,
        category: optionalLabelSchema,
        expectedTitle: optionalLabelSchema,
        expectedId: documentIdSchema.optional(),
        notes: z.string().max(MAX_NOTES_CHARS).optional(),
        limit: z.number().int().min(1).max(20).optional()
      }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async (input) => {
      const report = await withRepositoryAsync((repo) => repo.reportQuery(input));
      return { content: [{ type: "text" as const, text: report.issueMarkdown }], structuredContent: structured(report) };
    }
  );

  registerTool(
    "ibmi_docs_recipes",
    {
      title: "IBM i Docs usage recipes",
      description: "Return ready-to-use prompts and flows for agents, useful for onboarding and community contribution.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async () => {
      const recipes = withRepository((repo) => repo.recipes());
      return { content: [{ type: "text" as const, text: renderRecipes(recipes) }], structuredContent: structured({ recipes }) };
    }
  );

  registerTool(
    "ibmi_docs_diagnostics",
    {
      title: "IBM i corpus diagnostics",
      description: "Show version, coverage, sources, resolved pack path, and local repository counts.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async () => {
      const registeredTools = Object.keys((server as unknown as { _registeredTools?: Record<string, unknown> })._registeredTools ?? {});
      const diagnostics = withRepository((repo) => ({
        ...repo.diagnostics(),
        packResolution,
        mcpToolProfile: toolProfile,
        recommendedEntrypoint: "ibmi_docs_assist",
        registeredTools
      }));
      return { content: [{ type: "text" as const, text: JSON.stringify(diagnostics, null, 2) }], structuredContent: structured(diagnostics) };
    }
  );

  registerTool(
    "ibmi_docs_trace_report",
    {
      title: "IBM i Docs usage trace report",
      description: "Summarize optional local traces enabled with IBMI_DOCS_TRACE=1: search-only rate, search->read, answer/resolve usage, and recent events.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(200).optional() }),
      annotations: { readOnlyHint: true, idempotentHint: true }
    },
    async ({ limit }) => {
      const report = withRepository((repo) => repo.traceReport(limit));
      return { content: [{ type: "text" as const, text: renderTraceReport(report) }], structuredContent: structured(report) };
    }
  );

  if (process.env.IBMI_DOCS_ALLOW_NETWORK_SYNC === "1") {
    registerTool(
      "ibmi_docs_sync",
      {
        title: "Sync public IBM Docs",
        description: "Maintenance tool: refreshes the data pack from public IBM Docs only. Not registered in user runtime unless IBMI_DOCS_ALLOW_NETWORK_SYNC=1. Never uses local RDi or Eclipse Help.",
        inputSchema: z.object({
          maxPagesPerVersion: z.number().int().min(1).max(2000).optional(),
          versions: z.array(labelSchema).max(MAX_VERSION_ITEMS).optional()
        })
      },
      async ({ maxPagesPerVersion, versions }) => {
        const cacheDir = path.resolve("data", "ibm-docs-cache");
        await syncIbmDocs({ outDir: cacheDir, versions, maxPagesPerVersion: maxPagesPerVersion ?? 500 });
        const manifest = await buildDataPack({ inputDir: path.resolve("data"), outDir: packDir });
        return {
          content: [{ type: "text" as const, text: `IBM Docs sync complete. Documents: ${manifest.documents.length}. Source: public IBM Docs; local RDi not used.` }],
          structuredContent: structured({ enabled: true, documents: manifest.documents.length, sourcePolicy: "ibm-docs-only", maintenanceTool: true })
        };
      }
    );
  }

  // Resources and prompts reveal corpus and operation details. They are reserved for
  // advanced profiles so the normal client only discovers the one-shot answer.
  if (!isAgentProfile) {
    server.registerResource("ibmi-docs-manifest", "ibmi-docs://manifest", { title: "IBM i corpus manifest", mimeType: "application/json" }, async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(withRepository((repo) => repo.manifest()), null, 2) }]
    }));

    server.registerResource(
      "ibmi-docs-topic",
      new ResourceTemplate("ibmi-docs://topic/{id}", { list: undefined }),
      { title: "IBM i topic", mimeType: "text/plain" },
      async (uri, variables) => {
        const idValue = variables.id;
        const id = Array.isArray(idValue) ? idValue[0] : idValue;
        const result = withRepository((repo) => repo.read(String(id)));
        return { contents: [{ uri: uri.href, mimeType: "text/plain", text: result?.content ?? `Not found: ${String(id)}` }] };
      }
    );

    server.registerResource("ibmi-docs-coverage", "ibmi-docs://coverage", { title: "IBM i Docs coverage", mimeType: "application/json" }, async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(withRepository((repo) => repo.diagnostics()), null, 2) }]
    }));

    server.registerPrompt("query-ibmi-documentation", {
      title: "Query IBM i documentation",
      description: "Advanced prompt to resolve an IBM i query through ibmi_docs_assist.",
      argsSchema: { query: questionSchema }
    }, ({ query }) => ({ messages: [{ role: "user", content: { type: "text", text: `Use ibmi_docs_assist to answer this complete IBM i task: ${query}` } }] }));

    server.registerPrompt("review-rpgle-with-docs", {
      title: "Review RPGLE with documentation",
      description: "Advanced prompt to review RPGLE code with IBM i documentation.",
      argsSchema: { code: codeSchema }
    }, ({ code }) => ({ messages: [{ role: "user", content: { type: "text", text: `Use ibmi_docs_assist with language=RPGLE and code to review this code against IBM i documentation:\n\n${code}` } }] }));

    server.registerPrompt("diagnose-rnf-error", {
      title: "Diagnose RNF",
      description: "Advanced prompt to diagnose RNF messages.",
      argsSchema: { message: questionSchema }
    }, ({ message }) => ({ messages: [{ role: "user", content: { type: "text", text: `Use ibmi_docs_assist to diagnose this IBM i message: ${message}` } }] }));
  }

  return server;
}

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("IBM i Docs MCP ready on stdio; runtime without RDi/Eclipse Help dependency.");
}

function renderSearchResults(query: string, results: Array<any>): string {
  if (!results.length) return `No results for: ${query}`;
  return [`IBM i Docs results for: ${query}`, "", ...results.map((result, index) => [
    `${index + 1}. ${result.title}`,
    `   ID: ${result.id}`,
    `   Score: ${result.score}`,
    `   Version/Category: ${result.version} / ${result.category}`,
    `   Document kind: ${result.documentKind ?? "n/a"} · Key: ${result.canonicalTopicKey ?? "n/a"}`,
    `   Source: ${result.sourceKind} · ${result.canonicalUrl}`,
      result.requestedVersionScopeExpansion ? "   Warning: semantic scope expansion outside the requested version." : "",
    result.relevanceWarnings?.length ? `   Guardrails: ${result.relevanceWarnings.join(" | ")}` : "",
    `   Auto-attached full text: ${result.autoReadApplied ? `yes (${String(result.fullContent ?? "").length} characters)` : "no"}${result.textLength ? ` · topic=${result.textLength} characters` : ""}`,
    result.sectionsPreview?.length ? `   Section preview: ${result.sectionsPreview.map((section: any) => section.kind).join(", ")}` : "",
    `   Evidence: ${result.snippet}`
  ].filter(Boolean).join("\n"))].join("\n");
}

function renderEvidenceList(label: string, results: Array<any>): string {
  if (!results.length) return `No evidence for: ${label}`;
  return [`IBM i Docs evidence for: ${label}`, "", ...results.map((result, index) => [
    `${index + 1}. ${result.title}`,
    `   ID: ${result.id}`,
    `   Score: ${result.score}`,
    `   Version/Category: ${result.version} / ${result.category}`,
    `   Source: ${result.sourceKind} · ${result.canonicalUrl}`,
      result.requestedVersionScopeExpansion ? "   Warning: semantic scope expansion outside the requested version." : "",
    result.relevanceWarnings?.length ? `   Guardrails: ${result.relevanceWarnings.join(" | ")}` : "",
    `   Evidence: ${result.snippet}`
  ].filter(Boolean).join("\n"))].join("\n");
}

async function executeAssistTool(input: any): Promise<{
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}> {
  try {
    const assisted = await withRepositoryAsync((repo) => repo.assist(input));
    return publicAssistResult(assisted);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[ibmi-docs] Neural retrieval failed: ${detail}`);
    const installationProblem = /data pack|model|transformer|onnx|sqlite|local index/i.test(detail);
    return {
      content: [{
        type: "text",
        text: installationProblem
          ? "IBM i Docs could not query the local corpus because installation is incomplete or out of sync. From this fork run `npm install && npm run build && npm link`, then `ibmi-docs doctor`. For upstream npm use `npm install -g @ckirsch94/ibmi-docs-mcp@latest`."
          : "IBM i Docs could not complete this query. Run `ibmi-docs doctor`; if diagnostics look correct, report the case without credentials or private code."
      }],
      isError: true
    };
  }
}

function publicAssistResult(assist: any): { content: Array<{ type: "text"; text: string }> } {
  const answer = String(assist?.answer ?? "").trim();
  return {
    content: [{
      type: "text",
      text: answer || "No sufficiently related documentary evidence was found in the IBM i corpus to answer reliably."
    }]
  };
}

function renderResolve(resolved: any): string {
  return [
    `Query: ${resolved.question}`,
    `Intent: ${resolved.intent}`,
    `Confidence: ${resolved.confidence}`,
    `Policy: ${resolved.policy?.description ?? "n/a"}`,
    "",
    resolved.answer,
    "",
    "Executed workflow:",
    ...(resolved.stages as Array<any>).map((stage) => `- [${stage.status}] ${stage.tool}: ${stage.reason}${stage.outputSummary ? ` (${stage.outputSummary})` : ""}`),
    "",
    "Citations:",
    bullet((resolved.citations as Array<any>).map((citation) => `${citation.title} (${citation.id}, ${citation.version}, ${citation.sourceKind})`)),
    "",
    "Warnings:",
    bullet(resolved.warnings)
  ].join("\n");
}

function renderReadResult(result: any): string {
  return [`Title: ${result.title}`, `ID: ${result.id}`, `Version/Category: ${result.version} / ${result.category}`, `Taxonomy: ${result.taxonomy?.kind ?? "n/a"} · ${result.taxonomy?.label ?? "n/a"}`, `Source: ${result.sourceKind} · ${result.canonicalUrl}`, `SHA-256: ${result.sha256}`, "", String(result.content ?? "")].join("\n");
}

function renderSections(result: any): string {
  const topic = result.topic;
  const sections = result.sections as Array<{ kind: string; title: string; content: string; startLine: number; endLine: number }>;
  return [`Sections for: ${topic.title} (${topic.id})`, "", ...sections.map((section, index) => [
    `${index + 1}. [${section.kind}] ${section.title} · lines ${section.startLine}-${section.endLine}`,
    section.content.slice(0, 700)
  ].join("\n"))].join("\n\n");
}

function renderAnswer(answer: any): string {
  return [
    `Question: ${answer.question}`,
    `Confianza: ${answer.confidence}`,
    "",
    answer.answer,
    "",
    "Citations:",
    bullet((answer.citations as Array<any>).map((citation) => `${citation.title} (${citation.id}, ${citation.version}, ${citation.sourceKind})`)),
    "",
    "Warnings:",
    bullet(answer.warnings)
  ].join("\n");
}

function renderContext(context: any): string {
  return [
    `IBM i context for: ${context.task}`,
    "",
    context.answer,
    "",
    "Intent:",
    JSON.stringify(context.intent, null, 2),
    "",
    "Internal workflow executed:",
    bullet((context.appliedWorkflow as Array<any>).map((stage) => `[${stage.status}] ${stage.reason}${stage.outputSummary ? ` (${stage.outputSummary})` : ""}`)),
    "",
    "Suggested technical actions:",
    bullet(context.actionItems),
    "",
    "Suggested commands:",
    bullet(context.compileCommands),
    "",
    "Options to review:",
    bullet(context.optionsToReview),
    "",
    "Materialized reads:",
    bullet((context.reads as Array<any>).map((read) => `${read.title} (${read.id}, ${read.version}, ${read.textLength} characters)`)),
    "",
    "Focused sections:",
    bullet((context.sections as Array<any>).flatMap((topic) => (topic.sections as Array<any>).map((section) => `${topic.title} > ${section.title} [${section.kind}]`))),
    "",
    "Risks/pitfalls:",
    bullet(context.pitfalls),
    "",
    renderEvidenceList("contextual evidence", context.evidence as Array<any>),
    "",
    "Warnings:",
    bullet(context.warnings)
  ].join("\n");
}

function renderCompileGuidance(guidance: any): string {
  return [`Compilation guidance ${guidance.language} -> ${guidance.target}`, "", "Recommended commands:", bullet(guidance.recommendedCommands), "", "Related commands:", bullet(guidance.relatedCommands), "", "Options to review:", bullet(guidance.optionsToReview), "", "Pitfalls:", bullet(guidance.pitfalls), "", renderEvidenceList("compilation evidence", guidance.evidence as Array<any>)].join("\n");
}

function renderMessageExplanation(explanation: any): string {
  return [
    `Message: ${explanation.messageId}`,
    `Family/Category: ${explanation.family} / ${explanation.category}`,
    `Coverage: ${explanation.coverageStatus ?? "n/a"}${explanation.specificMatch === false ? " (no specific entry)" : ""}`,
    `Summary: ${explanation.summary}`,
    ...(explanation.warnings?.length ? ["", "Warnings:", bullet(explanation.warnings)] : []),
    "",
    "Recovery checklist:",
    bullet(explanation.recoveryChecklist),
    "",
    renderEvidenceList(String(explanation.messageId), explanation.evidence as Array<any>)
  ].join("\n");
}

function renderRelated(related: any): string {
  const topic = related.topic as { title?: string; id?: string } | null;
  return [`Base topic: ${topic?.title ?? "not found"} (${topic?.id ?? "no id"})`, "", "Version equivalents:", renderEvidenceList("equivalents", related.equivalentVersions as Array<any>), "", "Related:", renderEvidenceList("related", related.related as Array<any>)].join("\n");
}

function renderVersionComparison(comparison: any): string {
  const entries = comparison.versions as Array<{ version: string; found: boolean; result?: { title: string; id: string }; notes: string[] }>;
  return [`Version comparison for: ${comparison.query}`, "", ...entries.map((entry) => [
    `- ${entry.version}: ${entry.found ? `${entry.result?.title} (${entry.result?.id})` : "no result"}`,
    ...entry.notes.map((note) => `  - ${note}`)
  ].join("\n")), "", renderEvidenceList("comparative evidence", comparison.evidence as Array<any>)].join("\n");
}

function renderRankingExplanation(explanation: any): string {
  return [
    `Ranking for: ${explanation.query}`,
    `Neural queries: ${(explanation.semanticQueries as string[]).join(" | ") || "n/a"}`,
    "",
    ...(explanation.results as Array<any>).map((item, index) => [
      `${index + 1}. ${item.hit.title} · score=${item.hit.score} · ${item.taxonomy.kind} · ${item.documentKind ?? item.hit.documentKind ?? "n/a"}`,
      ...item.reasons.map((reason: string) => `   - ${reason}`),
      ...((item.relevanceWarnings as string[] | undefined) ?? item.hit.relevanceWarnings ?? []).map((warning: string) => `   - guardrail: ${warning}`)
    ].join("\n"))
  ].join("\n");
}

function renderQualityReport(report: any): string {
  return [
    `Corpus quality: ${report.ok ? "OK" : "REVIEW"}`,
    `Corpus: ${report.corpusVersion}`,
    `Documentos/chunks: ${report.documents}/${report.chunks}`,
    "",
    "Quality gate:",
    bullet((report.qualityPolicy?.checks as Array<any> ?? []).map((check) => `${check.ok ? "OK" : "FAIL"} ${check.name}: ${check.actual} (${check.operator} ${check.threshold})`)),
    "",
    "Categories:",
    JSON.stringify(report.coverage.byCategory, null, 2),
    "",
    "Document kinds:",
    JSON.stringify(report.documentKinds, null, 2),
    "",
    "Highlighted short topics:",
    bullet((report.shortDocuments as Array<any>).slice(0, 10).map((doc) => `${doc.title} (${doc.id}) · ${doc.textLength} chars`)),
    "",
    "Highlighted canonical duplicates:",
    bullet((report.duplicateCanonicalTopics as Array<any>).slice(0, 10).map((item) => `${item.canonicalTopicKey} · ${item.count} docs · ${item.versions.join(", ")}`)),
    "",
    "Recommendations:",
    bullet(report.recommendations)
  ].join("\n");
}

function renderRecipes(recipes: Array<any>): string {
  return ["IBM i Docs recipes:", "", ...recipes.map((recipe) => [
    `- ${recipe.title} (${recipe.id})`,
    `  Prompt: ${recipe.prompt}`,
    `  Tools: ${(recipe.tools as string[]).join(", ")}`,
    `  Outcome: ${recipe.expectedOutcome}`
  ].join("\n"))].join("\n\n");
}

function renderCodeValidation(validation: any): string {
  const findings = validation.findings as Array<{ severity: string; title: string; detail: string }>;
  return [`Documentary validation for ${validation.language}`, `Signals: ${(validation.detectedSignals as string[]).join(", ") || "no signals"}`, "", "Findings:", ...findings.map((finding) => `- [${finding.severity}] ${finding.title}: ${finding.detail}`), "", renderEvidenceList("validation evidence", validation.evidence as Array<any>)].join("\n");
}

function renderTraceReport(report: any): string {
  return [
    `IBM i Docs trace: ${report.enabled ? "active" : "inactive"}`,
    `File: ${report.traceFile}`,
    `Eventos: ${report.events}`,
    `Search events: ${report.searchEvents}`,
    `Search-only rate: ${report.searchOnlyRate}%`,
    `Search->read rate: ${report.searchThenReadRate}%`,
    `Assist usage rate: ${report.assistUsageRate}%`,
    `Scope expansions: ${report.scopeExpansionCount ?? 0}`,
    "",
    "Scope expansion feedback:",
    bullet(((report.scopeExpansionFeedback as Array<any>) ?? []).map((item) => `${item.kind} ${item.requestedScope} -> ${item.usedScope}: ${item.improvementHint}`)),
    "",
    "By tool:",
    JSON.stringify(report.byTool, null, 2),
    "",
    "Recent:",
    ...((report.recent as Array<any>) ?? []).slice(-10).map((event) => `- ${event.timestamp} ${event.tool} ${event.queryPreview ?? event.queryFingerprint ?? event.id ?? ""} (${event.durationMs} ms)`)
  ].join("\n");
}

function structured(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function bullet(value: unknown): string {
  const items = Array.isArray(value) ? value : [];
  return items.length ? items.map((item) => `- ${String(item)}`).join("\n") : "- n/a";
}

if (process.argv[1] && path.resolve(process.argv[1]) === moduleFile) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exit(1);
  });
}
