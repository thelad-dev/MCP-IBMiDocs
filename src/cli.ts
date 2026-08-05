#!/usr/bin/env node
import path from "node:path";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { syncIbmDocs } from "./ingest/ibmDocsCrawler.js";
import { buildDataPack } from "./ingest/packBuilder.js";
import { CorpusRepository } from "./repository/CorpusRepository.js";
import { archiveDataPack, installDataPack, installLatestDataPack, lintContribution, listCandidatePacks, verifyDataPack } from "./pack/dataPack.js";
import { loadPackageVersion } from "./util/packageVersion.js";
import { defaultUserPackDir, resolvePackDir } from "./util/paths.js";
import { getLocale, resolveLocale, setLocale, t } from "./util/i18n.js";

function parseEarlyLocale(argv: string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--locale" && argv[index + 1]) return argv[index + 1];
    if (arg?.startsWith("--locale=")) return arg.slice("--locale=".length);
  }
  return undefined;
}

setLocale(resolveLocale({ cliLocale: parseEarlyLocale(process.argv) }));

const assistLocale = () => ({ responseLocale: getLocale() });

const program = new Command();
program
  .name("ibmi-docs")
  .description(t("cli.commands.program.description"))
  .version(loadPackageVersion())
  .option("--locale <locale>", t("cli.options.locale"), (value) => {
    setLocale(resolveLocale({ cliLocale: value }));
    return value;
  });

program
  .command("export-rdi", { hidden: process.env.IBMI_DOCS_ENABLE_INTERNAL !== "1" })
  .description(t("cli.commands.export_rdi.description"))
  .requiredOption("--base-url <url>", t("cli.options.base_url"))
  .option("--out <dir>", t("cli.options.out"), "data/rdi-export")
  .option("--max-topics <n>", t("cli.options.max_topics"), "30000")
  .option("--concurrency <n>", t("cli.options.concurrency"), "8")
  .action(async (opts) => {
    const manifest = await exportRdiInternal({
      baseUrl: String(opts.baseUrl),
      outDir: String(opts.out),
      maxTopics: Number(opts.maxTopics),
      concurrency: Number(opts.concurrency)
    });
    console.error(t("cli.messages.export_rdi_complete", { count: manifest.documents.length, out: opts.out }));
  });

program
  .command("sync-ibm")
  .description(t("cli.commands.sync_ibm.description"))
  .option("--out <dir>", t("cli.options.out"), "data/ibm-docs-cache")
  .option("--versions <list>", t("cli.options.versions"), "7.3.0,7.4.0,7.5.0,7.6.0")
  .option("--max-pages-per-version <n>", t("cli.options.max_pages_per_version"), "500")
  .option("--concurrency <n>", t("cli.options.concurrency"), "5")
  .action(async (opts) => {
    const versions = String(opts.versions).split(",").map((value) => value.trim()).filter(Boolean);
    const manifest = await syncIbmDocs({
      outDir: String(opts.out),
      versions,
      maxPagesPerVersion: Number(opts.maxPagesPerVersion),
      concurrency: Number(opts.concurrency)
    });
    console.error(t("cli.messages.sync_ibm_complete", { count: manifest.documents.length, out: opts.out }));
  });

program
  .command("build-pack")
  .description(t("cli.commands.build_pack.description"))
  .option("--input <dir>", t("cli.options.input"), "data")
  .option("--out <dir>", t("cli.options.out"), "data/pack")
  .action(async (opts) => {
    const manifest = await buildDataPack({ inputDir: String(opts.input), outDir: String(opts.out) });
    console.error(t("cli.messages.build_pack_complete", { count: manifest.documents.length, out: opts.out }));
  });

program
  .command("diagnostics")
  .description(t("cli.commands.diagnostics.description"))
  .option("--pack <dir>", t("cli.options.pack"))
  .action((opts) => withRepo(String(opts.pack ?? ""), (repo, resolution) => printJson({ ...repo.diagnostics(), packResolution: resolution })));

program
  .command("search")
  .description(t("cli.commands.search.description"))
  .argument("<query>", t("cli.commands.search.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--category <category>", t("cli.options.category"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--limit <n>", t("cli.options.limit"), "8")
  .option("--auto-read", t("cli.options.auto_read"))
  .option("--sections", t("cli.options.sections"))
  .action(async (query, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.search({
    query,
    category: opts.category,
    version: getIbmVersion(opts),
    limit: Number(opts.limit),
    autoRead: Boolean(opts.autoRead),
    includeSections: Boolean(opts.sections)
  }))));

program
  .command("read")
  .description(t("cli.commands.read.description"))
  .argument("<id>", t("cli.commands.read.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .action((id, opts) => withRepo(String(opts.pack ?? ""), (repo) => {
    const result = repo.read(id);
    if (!result) throw new Error(t("cli.errors.topic_not_found", { id }));
    console.log(result.content);
  }));

program
  .command("sections")
  .description(t("cli.commands.sections.description"))
  .argument("<id>", t("cli.commands.read.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .action((id, opts) => withRepo(String(opts.pack ?? ""), (repo) => printJson(repo.sections(id))));

program
  .command("answer")
  .description(t("cli.commands.answer.description"))
  .argument("<question>", t("cli.commands.answer.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--language <language>", t("cli.options.language"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--category <category>", t("cli.options.category"))
  .option("--limit <n>", t("cli.options.limit"), "5")
  .action(async (question, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.assist({
    question,
    language: opts.language,
    version: getIbmVersion(opts),
    category: opts.category,
    limit: Number(opts.limit),
    ...assistLocale()
  }))));

program
  .command("assist")
  .description(t("cli.commands.assist.description"))
  .argument("<question>", t("cli.commands.assist.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--language <language>", t("cli.options.language"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--category <category>", t("cli.options.category"))
  .option("--code <code>", t("cli.options.code"))
  .option("--depth <depth>", t("cli.options.depth"), "standard")
  .option("--limit <n>", t("cli.options.limit"), "6")
  .option("--debug-json", t("cli.options.debug_json"))
  .action(async (question, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => {
    const result = await repo.assist({
      question,
      language: opts.language,
      version: getIbmVersion(opts),
      category: opts.category,
      code: opts.code,
      depth: opts.depth,
      limit: Number(opts.limit),
      ...assistLocale()
    });
    if (opts.debugJson) printJson(result);
    else process.stdout.write(`${result.answer}\n`);
  }));

program
  .command("resolve")
  .description(t("cli.commands.resolve.description"))
  .argument("<question>", t("cli.commands.answer.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--language <language>", t("cli.options.language"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--category <category>", t("cli.options.category"))
  .option("--code <code>", t("cli.options.code"))
  .option("--limit <n>", t("cli.options.limit"), "6")
  .action(async (question, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.assist({
    question,
    language: opts.language,
    version: getIbmVersion(opts),
    category: opts.category,
    code: opts.code,
    limit: Number(opts.limit),
    ...assistLocale()
  }))));

program
  .command("context")
  .description(t("cli.commands.context.description"))
  .argument("<task>", t("cli.commands.context.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--language <language>", t("cli.options.language"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--limit <n>", t("cli.options.limit"), "8")
  .action(async (task, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.assist({
    question: task,
    language: opts.language,
    version: getIbmVersion(opts),
    limit: Number(opts.limit),
    ...assistLocale()
  }))));

program
  .command("compile-guidance")
  .description(t("cli.commands.compile_guidance.description"))
  .requiredOption("--language <language>", t("cli.commands.compile_guidance.language_required"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--target <target>", t("cli.options.target"))
  .option("--embedded-sql", t("cli.options.embedded_sql"))
  .option("--uses-copybook", t("cli.options.uses_copybook"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--limit <n>", t("cli.options.limit"), "8")
  .action(async (opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.assist({
    question: [
      t("cli.compile_guidance.question_prefix", { language: String(opts.language) }),
      opts.target ? t("cli.compile_guidance.target", { target: opts.target }) : "",
      opts.embeddedSql ? t("cli.compile_guidance.embedded_sql") : "",
      opts.usesCopybook ? t("cli.compile_guidance.uses_copybook") : ""
    ].filter(Boolean).join(" "),
    language: String(opts.language),
    version: getIbmVersion(opts),
    limit: Number(opts.limit),
    ...assistLocale()
  }))));

program
  .command("explain-message")
  .description(t("cli.commands.explain_message.description"))
  .argument("<messageId>", t("cli.commands.explain_message.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--limit <n>", t("cli.options.limit"), "6")
  .action(async (messageId, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.assist({
    question: t("cli.explain_message.question", { messageId }),
    limit: Number(opts.limit),
    ...assistLocale()
  }))));

program
  .command("related")
  .description(t("cli.commands.related.description"))
  .argument("<id>", t("cli.commands.read.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--limit <n>", t("cli.options.limit"), "8")
  .action((id, opts) => withRepo(String(opts.pack ?? ""), (repo) => printJson(repo.related(id, { limit: Number(opts.limit) }))));

program
  .command("compare-versions")
  .description(t("cli.commands.compare_versions.description"))
  .argument("<query>", t("cli.commands.search.argument"))
  .requiredOption("--versions <list>", t("cli.commands.compare_versions.versions_required"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--category <category>", t("cli.options.category"))
  .option("--limit <n>", t("cli.options.limit"), "5")
  .action(async (query, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => {
    const versions = parseList(String(opts.versions));
    const entries = [];
    const evidence = [];
    for (const version of versions) {
      const hits = await repo.search({ query, version, category: opts.category, limit: Number(opts.limit) });
      const top = hits[0];
      if (top) evidence.push(top);
      entries.push({
        version,
        found: Boolean(top),
        result: top,
        notes: top
          ? [t("cli.compare_versions.top_neural", { title: top.title, version: top.version, category: top.category })]
          : [t("cli.compare_versions.no_evidence")]
      });
    }
    printJson({ query, versions: entries, evidence });
  }));

program
  .command("validate-code-context")
  .description(t("cli.commands.validate_code_context.description"))
  .requiredOption("--language <language>", t("cli.options.language"))
  .option("--code <code>", t("cli.options.code"))
  .option("--code-file <file>", t("cli.options.code_file"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--limit <n>", t("cli.options.limit"), "8")
  .action(async (opts) => {
    const code = await readCodeInput(opts);
    await withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.assist({
      question: t("cli.validate_code_context.question", { language: String(opts.language) }),
      language: String(opts.language),
      code,
      limit: Number(opts.limit),
      ...assistLocale()
    })));
  });

program
  .command("explain-ranking")
  .description(t("cli.commands.explain_ranking.description"))
  .argument("<query>", t("cli.commands.search.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--category <category>", t("cli.options.category"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--top <n>", t("cli.options.top"), "5")
  .action(async (query, opts) => withRepoAsync(String(opts.pack ?? ""), async (repo) => printJson(await repo.explainRanking({
    query,
    category: opts.category,
    version: getIbmVersion(opts),
    top: Number(opts.top)
  }))));

program
  .command("report-query")
  .description(t("cli.commands.report_query.description"))
  .argument("<query>", t("cli.commands.search.argument"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--category <category>", t("cli.options.category"))
  .option("--ibmi-version <version>", t("cli.options.ibmi_version"))
  .option("--release <version>", t("cli.options.release"))
  .option("--expected-title <title>", t("cli.options.expected_title"))
  .option("--expected-id <id>", t("cli.options.expected_id"))
  .option("--notes <text>", t("cli.options.notes"))
  .option("--limit <n>", t("cli.options.limit"), "8")
  .option("--out <file>", t("cli.options.out"))
  .action(async (query, opts) => {
    const report = await withRepoAsync(String(opts.pack ?? ""), async (repo) => repo.reportQuery({
      query,
      category: opts.category,
      version: getIbmVersion(opts),
      expectedTitle: opts.expectedTitle,
      expectedId: opts.expectedId,
      notes: opts.notes,
      limit: Number(opts.limit)
    }));
    if (opts.out) {
      const outFile = path.resolve(String(opts.out));
      await fs.mkdir(path.dirname(outFile), { recursive: true });
      await fs.writeFile(outFile, report.issueMarkdown, "utf8");
    }
    printJson(report);
  });

program
  .command("validate-pack")
  .description(t("cli.commands.validate_pack.description"))
  .option("--pack <dir>", t("cli.options.pack"))
  .action((opts) => withRepo(String(opts.pack ?? ""), (repo) => {
    const diagnostics = repo.packDiagnostics();
    printJson(diagnostics);
    if (!diagnostics.ok) process.exitCode = 1;
  }));

program
  .command("doctor")
  .description(t("cli.commands.doctor.description"))
  .option("--pack <dir>", t("cli.options.pack"))
  .action((opts) => withRepo(String(opts.pack ?? ""), (repo, resolution) => {
    const pack = repo.packDiagnostics();
    printJson({ ok: pack.ok, packResolution: resolution, pack, runtimePolicy: t("cli.doctor.runtime_policy") });
    if (!pack.ok) process.exitCode = 1;
  }));

program
  .command("quality-report")
  .description(t("cli.commands.quality_report.description"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--fail-on-not-ok", t("cli.options.fail_on_not_ok"))
  .action((opts) => withRepo(String(opts.pack ?? ""), (repo) => {
    const report = repo.qualityReport();
    printJson(report);
    if (opts.failOnNotOk && !report.ok) process.exitCode = 1;
  }));

program
  .command("recipes")
  .description(t("cli.commands.recipes.description"))
  .option("--pack <dir>", t("cli.options.pack"))
  .action((opts) => withRepo(String(opts.pack ?? ""), (repo) => printJson(repo.recipes())));

program
  .command("trace-report")
  .description(t("cli.commands.trace_report.description"))
  .option("--pack <dir>", t("cli.options.pack"))
  .option("--limit <n>", t("cli.commands.trace_report.recent_events"), "30")
  .option("--format <format>", t("cli.options.format"), "json")
  .option("--out <file>", t("cli.options.out"))
  .action(async (opts) => {
    const report = withRepo(String(opts.pack ?? ""), (repo) => repo.traceReport(Number(opts.limit)));
    const format = String(opts.format ?? "json").toLowerCase();
    const payload = format === "markdown" ? renderTraceReportMarkdown(report) : JSON.stringify(report, null, 2);
    if (opts.out) {
      const outFile = path.resolve(String(opts.out));
      await fs.mkdir(path.dirname(outFile), { recursive: true });
      await fs.writeFile(outFile, payload, "utf8");
    }
    console.log(payload);
  });

program
  .command("setup")
  .description(t("cli.commands.setup.description"))
  .option("--pack <dir>", t("cli.options.pack"), defaultUserPackDir())
  .option("--print-codex", t("cli.options.print_codex"))
  .option("--quality-gate <mode>", t("cli.options.quality_gate"), "warn")
  .action(async (opts) => {
    const packDir = String(opts.pack);
    const verified = await verifyDataPack(packDir);
    const checks = [
      { name: "node", ok: Boolean(process.version), detail: process.version },
      { name: "data-pack", ok: verified.ok, detail: verified.issues.join("; ") || `${verified.corpusVersion} (${verified.documents} docs)` }
    ];
    if (verified.ok) {
      await withRepoAsync(packDir, async (repo) => {
        for (const smoke of smokeCases()) {
          const result = await repo.assist({
            question: smoke.question,
            language: smoke.language,
            depth: "concise",
            limit: 3,
            ...assistLocale()
          });
          const ok = result.relevance.supported && smoke.ok(result.answer);
          checks.push({
            name: `smoke:${smoke.id}`,
            ok,
            detail: result.answer.replace(/\s+/g, " ").slice(0, 180) || t("cli.setup.no_answer")
          });
        }
        const quality = repo.qualityReport();
        const qualityMode = String(opts.qualityGate ?? "warn").toLowerCase();
        if (qualityMode !== "off") {
          checks.push({
            name: "quality-report",
            ok: quality.ok || qualityMode === "warn",
            detail: quality.ok ? "ok" : t("cli.setup.quality_warning", {
              stubs: quality.documentKinds.stub,
              sparse: quality.sparseCategories.map((item) => item.category).join(",") || "n/a"
            })
          });
        }
      });
    }
    const ok = checks.every((check) => check.ok);
    printJson({
      ok,
      packDir: path.resolve(packDir),
      checks,
      codexConfig: opts.printCodex ? renderCodexConfig({ command: process.execPath, server: defaultServerPath(), cwd: path.dirname(defaultServerPath()), pack: path.resolve(packDir) }) : undefined
    });
    if (!ok) process.exitCode = 1;
  });

program
  .command("codex-config")
  .description(t("cli.commands.codex_config.description"))
  .option("--pack <dir>", t("cli.options.pack"), defaultUserPackDir())
  .option("--command <path>", t("cli.options.command"), process.execPath)
  .option("--server <path>", t("cli.options.server"), defaultServerPath())
  .option("--cwd <dir>", t("cli.options.cwd"), path.dirname(defaultServerPath()))
  .action((opts) => {
    console.log(renderCodexConfig({ command: opts.command, server: opts.server, cwd: opts.cwd, pack: opts.pack }));
  });

const pack = program.command("pack").description(t("cli.commands.pack.description"));
pack
  .command("verify")
  .description(t("cli.commands.pack_verify.description"))
  .option("--pack <dir>", t("cli.options.pack"), defaultUserPackDir())
  .action(async (opts) => {
    const result = await verifyDataPack(String(opts.pack));
    printJson(result);
    if (!result.ok) process.exitCode = 1;
  });

pack
  .command("list")
  .description(t("cli.commands.pack_list.description"))
  .option("--root <dir>", t("cli.options.root"), path.dirname(defaultUserPackDir()))
  .action(async (opts) => printJson(await listCandidatePacks(String(opts.root))));

pack
  .command("install")
  .description(t("cli.commands.pack_install.description"))
  .option("--from <source>", t("cli.options.from"))
  .option("--latest", t("cli.options.latest"))
  .option("--out <dir>", t("cli.options.out"), defaultUserPackDir())
  .action(async (opts) => {
    if (!opts.from && !opts.latest) throw new Error(t("cli.errors.pack_install_source"));
    try {
      const result = opts.latest
        ? await installLatestDataPack({ outDir: String(opts.out) })
        : await installDataPack({ from: String(opts.from), outDir: String(opts.out) });
      printJson(result);
    } catch (error) {
      throw new Error(formatPackInstallError(error));
    }
  });

pack
  .command("update")
  .description(t("cli.commands.pack_update.description"))
  .option("--out <dir>", t("cli.options.out"), defaultUserPackDir())
  .action(async (opts) => {
    const result = await installLatestDataPack({ outDir: String(opts.out) });
    printJson(result);
  });

pack
  .command("archive")
  .description(t("cli.commands.pack_archive.description"))
  .option("--pack <dir>", t("cli.options.pack"), "data/pack")
  .option("--out <file>", t("cli.options.out"), "dist/ibmi-docs-pack.tgz")
  .action(async (opts) => {
    const result = await archiveDataPack({ packDir: String(opts.pack), outFile: String(opts.out) });
    printJson(result);
  });

pack
  .command("lint-contribution")
  .description(t("cli.commands.pack_lint_contribution.description"))
  .requiredOption("--input <dir>", t("cli.commands.pack_lint_contribution.input_required"))
  .action(async (opts) => {
    const result = await lintContribution(String(opts.input));
    printJson(result);
    if (!result.ok) process.exitCode = 1;
  });

function withRepo<T>(explicitPack: string, callback: (repo: CorpusRepository, resolution: ReturnType<typeof resolvePackDir>) => T): T {
  const resolution = resolvePackDir(import.meta.url, explicitPack || undefined);
  const repo = new CorpusRepository(resolution.packDir);
  try {
    return callback(repo, resolution);
  } finally {
    repo.close();
  }
}

async function withRepoAsync<T>(explicitPack: string, callback: (repo: CorpusRepository, resolution: ReturnType<typeof resolvePackDir>) => Promise<T>): Promise<T> {
  const resolution = resolvePackDir(import.meta.url, explicitPack || undefined);
  const repo = new CorpusRepository(resolution.packDir);
  try {
    return await callback(repo, resolution);
  } finally {
    repo.close();
  }
}

function getIbmVersion(opts: Record<string, unknown>): string | undefined {
  return (opts.ibmiVersion ?? opts.release) ? String(opts.ibmiVersion ?? opts.release) : undefined;
}

function parseList(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

async function exportRdiInternal(options: { baseUrl: string; outDir: string; maxTopics: number; concurrency: number }) {
  if (process.env.IBMI_DOCS_ENABLE_INTERNAL !== "1") {
    throw new Error(t("cli.errors.export_rdi_internal"));
  }
  const { exportRdiHelp } = await import("./ingest/rdiExporter.js");
  return exportRdiHelp(options);
}

function smokeCases(): Array<{ id: string; question: string; language?: string; ok: (answer: string) => boolean }> {
  return [
    {
      id: "CRTRPGMOD",
      question: t("cli.smoke.crtrpgmod.question"),
      language: "RPGLE",
      ok: (answer) => /CRTRPGMOD|Create RPG Module/i.test(answer)
    },
    {
      id: "RNF5393",
      question: t("cli.smoke.rnf5393.question"),
      language: "RPGLE",
      ok: (answer) => /RNF5393|CLEAR \*ALL|RESET \*ALL/i.test(answer)
    },
    {
      id: "SND-MSG",
      question: t("cli.smoke.snd_msg.question"),
      language: "RPGLE",
      ok: (answer) => /SND-MSG|Send a Message to the Joblog/i.test(answer)
    },
    {
      id: "SQLRPGLE",
      question: t("cli.smoke.sqlrpgle.question"),
      language: "SQLRPGLE",
      ok: (answer) => /CRTSQLRPGI|embedded SQL|SQL embebido|precompiler|RPGPPOPT|\/COPY|\/INCLUDE/i.test(answer)
    }
  ];
}

function formatPackInstallError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/HTTP 404|Not Found/i.test(message)) {
    return [
      message,
      t("cli.errors.pack_install_404_line2"),
      t("cli.errors.pack_install_404_line3")
    ].join("\n");
  }
  return message;
}

async function readCodeInput(opts: Record<string, unknown>): Promise<string> {
  if (opts.codeFile) return fs.readFile(path.resolve(String(opts.codeFile)), "utf8");
  if (opts.code) return String(opts.code);
  throw new Error(t("cli.errors.code_input"));
}

function renderCodexConfig(input: { command: string; server: string; cwd: string; pack: string }): string {
  return [
    "[mcp_servers.ibmi-docs]",
    `command = ${tomlBasicString(input.command)}`,
    `args = [${tomlBasicString(input.server)}]`,
    `cwd = ${tomlBasicString(input.cwd)}`,
    "startup_timeout_sec = 30.0",
    "tool_timeout_sec = 120.0",
    "",
    "[mcp_servers.ibmi-docs.env]",
    `IBMI_DOCS_PACK_DIR = ${tomlBasicString(input.pack)}`,
    `IBMI_DOCS_TOOL_PROFILE = ${tomlBasicString("agent")}`
  ].join("\n");
}

function defaultServerPath(): string {
  const sibling = fileURLToPath(new URL("./server.js", import.meta.url));
  if (fsSync.existsSync(sibling)) return sibling;
  return path.resolve("dist", "src", "server.js");
}

function tomlBasicString(value: string): string {
  return JSON.stringify(String(value));
}

function renderTraceReportMarkdown(report: any): string {
  const feedback = Array.isArray(report.scopeExpansionFeedback) ? report.scopeExpansionFeedback : [];
  const recent = Array.isArray(report.recent) ? report.recent : [];
  return [
    t("cli.trace.title"),
    "",
    t("cli.trace.intro_line1"),
    t("cli.trace.intro_line2"),
    "",
    t("cli.trace.summary"),
    "",
    `- ${t("cli.trace.trace_active")}: ${report.enabled ? t("cli.trace.yes") : t("cli.trace.no")}`,
    `- ${t("cli.trace.trace_file")}: ${report.traceFile}`,
    `- ${t("cli.trace.events_analyzed")}: ${report.events}`,
    `- ${t("cli.trace.scope_expansions")}: ${report.scopeExpansionCount ?? 0}`,
    `- ${t("cli.trace.by_kind")}: ${JSON.stringify(report.scopeExpansionByKind ?? {})}`,
    `- ${t("cli.trace.by_requested_scope")}: ${JSON.stringify(report.scopeExpansionByRequestedScope ?? {})}`,
    "",
    t("cli.trace.actionable_feedback"),
    "",
    ...(feedback.length
      ? feedback.map((item: any, index: number) => [
        `### ${index + 1}. ${item.kind}: ${item.requestedScope} -> ${item.usedScope}`,
        "",
        `- ${t("cli.trace.query")}: \`${item.queryPreview ?? item.queryFingerprint ?? t("cli.trace.not_stored")}\``,
        `- ${t("cli.trace.top_result")}: ${item.topResultTitle ?? "n/a"} (${item.topResultId ?? t("cli.trace.no_id")})`,
        `- ${t("cli.trace.reason")}: ${item.reason}`,
        `- ${t("cli.trace.improvement_hint")}: ${item.improvementHint}`,
        `- ${t("cli.trace.timestamp")}: ${item.timestamp}`,
        ""
      ].join("\n"))
      : [t("cli.trace.no_scope_expansions"), ""]),
    t("cli.trace.recent_events"),
    "",
    "```json",
    JSON.stringify(recent.slice(-10), null, 2),
    "```"
  ].join("\n");
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

program.parseAsync(process.argv).catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
