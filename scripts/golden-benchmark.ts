import fs from "node:fs";
import { CorpusRepository } from "../src/repository/CorpusRepository.js";

interface BenchmarkQuery {
  name: string;
  query: string;
  category?: string;
  version?: string;
  mustBeFirstTitle?: string;
  mustContainTitle?: string;
  mustContainTitlePattern?: string;
  mustHaveResults?: boolean;
  required?: boolean;
}

const coreFixture = new URL("../tests/fixtures/golden-queries.json", import.meta.url);
const extendedFixture = new URL("../tests/fixtures/extended-golden-queries.json", import.meta.url);
const queries = [
  ...(JSON.parse(fs.readFileSync(coreFixture, "utf8")) as BenchmarkQuery[]),
  ...(JSON.parse(fs.readFileSync(extendedFixture, "utf8")) as BenchmarkQuery[])
];
const repo = new CorpusRepository(process.env.IBMI_DOCS_PACK_DIR ?? "data/pack");
const failures: Array<{ name: string; query: string; category?: string; reason: string; topTitles: string[] }> = [];
const started = Date.now();

async function main(): Promise<void> {
  for (const item of queries) {
    const results = await repo.search({ query: item.query, category: item.category, version: item.version, limit: 5 });
    const topTitles = results.slice(0, 5).map((hit) => hit.title);
    if (!results.length) {
      failures.push({ ...item, reason: "no results", topTitles });
      continue;
    }
    if (item.mustBeFirstTitle && results[0]?.title !== item.mustBeFirstTitle) {
      failures.push({ ...item, reason: `expected top: ${item.mustBeFirstTitle}; actual top: ${results[0]?.title}`, topTitles });
      continue;
    }
    if (item.mustContainTitle && !topTitles.some((title) => title.includes(item.mustContainTitle!))) {
      failures.push({ ...item, reason: `expected title missing from top 5: ${item.mustContainTitle}`, topTitles });
      continue;
    }
    if (item.mustContainTitlePattern && !new RegExp(item.mustContainTitlePattern, "i").test(topTitles.join("\n"))) {
      failures.push({ ...item, reason: `pattern not matched in top 5: ${item.mustContainTitlePattern}`, topTitles });
    }
  }

  repo.close();

  const passed = queries.length - failures.length;
  const passRate = queries.length ? passed / queries.length : 0;
  const report = {
    total: queries.length,
    passed,
    failed: failures.length,
    passRate: Math.round(passRate * 10000) / 100,
    durationMs: Date.now() - started,
    failures
  };
  console.log(JSON.stringify(report, null, 2));

  const requiredFailures = failures.filter((failure) => queries.some((query) => query.name === failure.name && (query.required || query.mustHaveResults)));

  if (requiredFailures.length) {
    console.error(`Golden benchmark failed on ${requiredFailures.length} required query(s).`);
    process.exit(1);
  }

  if (passRate < 0.95) {
    console.error(`Golden benchmark below threshold: ${report.passRate}% < 95%`);
    process.exit(1);
  }

  if (failures.some((failure) => /expected top|expected title|pattern/.test(failure.reason))) {
    console.error("Golden benchmark failed on an explicit precision expectation.");
    process.exit(1);
  }
}

main().catch((error) => {
  repo.close();
  console.error(error);
  process.exit(1);
});
