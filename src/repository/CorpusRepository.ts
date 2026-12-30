import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { appendTraceEvent, buildTraceReport, defaultTraceFile, isTraceEnabled, type TraceInputEvent } from "./trace/traceStore.js";
import {
  bufferToVector as bufferToNeuralVector,
  cosineSimilarity as neuralCosineSimilarity,
  embedTexts,
  embeddingModelDiagnostics,
  semanticQueryText
} from "./neuralEmbeddings.js";
import {
  rerankPassages,
  rerankerDiagnostics,
  type NeuralRerankedPassage
} from "./neuralReranker.js";
import { queryHeadDiagnostics } from "./neuralQueryHead.js";
import type {
  AnswerCitation,
  AssistCoverage,
  AssistOptions,
  AssistResult,
  AssistRetrievalHop,
  AssistRetrievalPlan,
  AssistTaskPlan,
  CategoryDiagnostics,
  ContextReadSummary,
  CorpusManifest,
  DocsIntent,
  DocsRecipe,
  PackDiagnostics,
  QualityReport,
  QueryReport,
  QueryReportOptions,
  RankingExplanation,
  RankingExplanationOptions,
  ReadResult,
  RelatedDocuments,
  RelatedOptions,
  SearchHit,
  SearchOptions,
  SourceKind,
  TopicSection,
  TraceScopeExpansion,
  TraceReport,
  VectorCoverageDiagnostics,
  WorkflowPolicy,
  WorkflowStage
} from "../types.js";
import { clamp } from "../util/common.js";
import { resolveContainedExistingPath } from "../util/paths.js";
import { assertInputLength, MAX_CODE_CHARS, MAX_LABEL_CHARS, MAX_QUESTION_CHARS } from "../util/inputLimits.js";

type Row = Record<string, unknown>;

interface NeuralCandidate {
  chunkId: string;
  chunkIndex: number;
  row: Row;
  documentId: string;
  title: string;
  body: string;
  category: string;
  version: string;
  breadcrumbs: string[];
  vector: Float32Array;
  titleVector: Float32Array;
}

interface NeuralPassageMatch {
  candidate: NeuralCandidate;
  similarity: number;
  perspective: string;
  perspectiveIndex: number;
}

interface NeuralDocumentAggregate {
  documentId: string;
  row: Row;
  title: string;
  category: string;
  version: string;
  breadcrumbs: string[];
  best: NeuralPassageMatch;
  primaryBest: NeuralPassageMatch;
  passages: NeuralPassageMatch[];
  perspectiveBest: Map<number, NeuralPassageMatch>;
}

interface NeuralAnswerCandidate extends NeuralRerankedPassage {
  candidate: NeuralCandidate;
  directSimilarity: number;
  embeddingSimilarity: number;
  reciprocalRankScore: number;
  perspectiveRrfScores: number[];
  perspectiveSimilarities: number[];
  perspectiveRerankerLogits: number[];
  basePerspectiveCount: number;
  titleRelevanceLogit: number;
  neuralConsensusScore: number;
}

interface NeuralAnswerSelection {
  candidates: NeuralAnswerCandidate[];
  directEmbeddingScore: number;
  supported: boolean;
  topRerankerLogit: number;
  topRerankerProbability: number;
}

interface NeuralCandidateCacheEntry {
  fingerprint: string;
  candidates: NeuralCandidate[];
  loadedAt: number;
}

const ANSWER_RETRIEVAL_PER_PERSPECTIVE = 512;
const ANSWER_RERANK_LIMIT = 160;
const ANSWER_TITLE_RERANK_LIMIT = 96;
const ANSWER_TITLE_COVERAGE_LIMIT = 512;
const ANSWER_BODY_TITLE_COVERAGE_LIMIT = 96;
const ANSWER_PERSPECTIVE_RERANK_LIMIT = 48;
// Support threshold calibrates in/out-of-corpus decision only. Evidence selection
// uses a separate floor so complementary passages the cross-encoder finds useful
// are not discarded even when insufficient alone to claim full query coverage.
const MIN_NEURAL_SUPPORT_LOGIT = 0.5;
// Leaves stable margin against small quantized ONNX numeric variation across
// operating systems, without lexical rules.
const MIN_NEURAL_CORROBORATION_LOGIT = -0.9;
// The agreement ratio is relative: some candidate always reaches 1, even when nothing
// in the corpus is close to the query. Weak evidence therefore also needs a minimum
// absolute query->corpus similarity. Measured: off-corpus JSON question 0.230, weakest
// in-corpus question accepted through this path 0.254.
const MIN_NEURAL_CORROBORATION_SIMILARITY = 0.24;
const MIN_NEURAL_PASSAGE_LOGIT = 0;
const QUALITY_MIN_DOCUMENTS = 5_000;
const QUALITY_MAX_STUB_RATE = 0.015;
const QUALITY_MAX_SHORT_DOCUMENT_RATE = 0.015;
const QUALITY_MIN_DOCUMENTS_PER_IBM_I_RELEASE = 100;
const QUALITY_MIN_SUBSTANTIAL_CATEGORIES = 8;
const QUALITY_MIN_DOCUMENTS_PER_SUBSTANTIAL_CATEGORY = 50;
const QUALITY_REQUIRED_RELEASES = ["7.3", "7.4", "7.5", "7.6"] as const;

const NEURAL_POLICY: WorkflowPolicy = {
  intent: "neural_retrieval",
  preferredTools: ["ibmi_docs_assist"],
  requiredEvidence: ["vector chunks", "materialized reads", "precomputed sections", "traceable citations"],
  defaultLimit: 6,
  description: "Local neural retrieval with Transformers.js over corpus embeddings."
};

const RECIPES: DocsRecipe[] = [
  {
    id: "agentic-query",
    title: "IBM i one-shot query",
    prompt: "Pass the full task to ibmi_docs_assist with language, version, and code when available.",
    tools: ["ibmi_docs_assist"],
    expectedOutcome: "Self-contained answer with evidence, reads, sections, steps, and validation."
  },
  {
    id: "ranking-audit",
    title: "Audit a documentary retrieval",
    prompt: "Use ibmi_docs_assist first; if the result is unsatisfactory, report the query with reproducible evidence.",
    tools: ["ibmi_docs_assist", "ibmi_docs_report_query"],
    expectedOutcome: "Reproducible case to improve corpus, embeddings, or evaluation."
  }
];

export class CorpusRepository {
  private static readonly candidateCache = new Map<string, NeuralCandidateCacheEntry>();

  private readonly db: Database.Database;
  readonly packDir: string;

  constructor(packDir = path.resolve("data", "pack")) {
    this.packDir = packDir;
    const dbPath = path.join(packDir, "ibmi-docs.sqlite");
    if (!fs.existsSync(dbPath)) throw new Error(`Local index does not exist: ${dbPath}. Run build-pack or install a data pack.`);
    this.db = new Database(dbPath, { readonly: true, fileMustExist: true });
  }

  close(): void {
    this.db.close();
  }

  manifest(): CorpusManifest {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get("manifest") as { value: string } | undefined;
    if (!row) throw new Error("Manifest not found inside SQLite.");
    return JSON.parse(row.value) as CorpusManifest;
  }

  diagnostics(): Record<string, unknown> {
    const manifest = this.manifest();
    return {
      corpusVersion: manifest.corpusVersion,
      generatedAt: manifest.generatedAt,
      sources: manifest.sources.map((source) => ({ id: source.id, kind: source.kind, documents: source.documentCount, exportedAt: source.exportedAt })),
      coverage: manifest.coverage,
      documents: this.scalarNumber("SELECT COUNT(*) FROM documents"),
      chunks: this.scalarNumber("SELECT COUNT(*) FROM chunks"),
      embedding: {
        provider: this.getMetaValue("embedding_provider") ?? "transformers-js-required",
        model: this.getMetaValue("embedding_model") ?? "model-not-installed",
        dimensions: Number(this.getMetaValue("embedding_dimensions") ?? 0),
        runtimePolicy: this.getMetaValue("embedding_runtime_policy") ?? "transformers-required",
        modelInstall: embeddingModelDiagnostics()
      },
      reranker: rerankerDiagnostics(),
      queryToCorpusHead: queryHeadDiagnostics(),
      vectorCoverage: this.vectorCoverageDiagnostics(),
      retrievalPolicy: "neural-only-transformers",
      runtimeDependency: "No RDi, no Eclipse Help, no local RDi endpoint"
    };
  }

  async search(options: SearchOptions): Promise<SearchHit[]> {
    const started = Date.now();
    const allowVersionExpansion = !(options as SearchOptions & { skipVersionExpansion?: boolean }).skipVersionExpansion;
    const query = String(options.query ?? "").trim();
    const version = normalizeVersionOption(options.version ?? options.ibmiVersion);
    const category = options.category ? String(options.category).trim() : undefined;
    assertInputLength(query, "Query", MAX_QUESTION_CHARS);
    assertInputLength(version, "Version", MAX_LABEL_CHARS);
    assertInputLength(category, "Category", MAX_LABEL_CHARS);
    const scopeExpansions: TraceScopeExpansion[] = [];
    if (!query) {
      this.recordTrace("ibmi_docs_search", started, { query: "", resultCount: 0 });
      return [];
    }

    this.assertNeuralDataPackReady();
    const perspectives = buildNeuralQueryPerspectives(query);
    const baseQueryVectors = await embedTexts(perspectives.map((perspective) => semanticQueryText(perspective)), { localOnly: true, kind: "query" });
    const queryVectors = baseQueryVectors;
    if (!queryVectors.length) {
      this.recordTrace("ibmi_docs_search", started, { query, resultCount: 0 });
      return [];
    }

    const limit = clamp(options.limit, 8, 1, 50);
    const candidates = this.getNeuralCandidates().filter((candidate) => {
      if (version && candidate.version !== version) return false;
      if (category && candidate.category !== category) return false;
      return true;
    });

    const aggregateByDocument = new Map<string, NeuralDocumentAggregate>();
    for (let perspectiveIndex = 0; perspectiveIndex < queryVectors.length; perspectiveIndex += 1) {
      const queryVector = queryVectors[perspectiveIndex];
      const perspective = perspectives[perspectiveIndex] ?? query;
      for (const candidate of candidates) {
        const similarity = neuralFacetSimilarity(queryVector, candidate);
        const match: NeuralPassageMatch = { candidate, similarity, perspective, perspectiveIndex };
        const existing = aggregateByDocument.get(candidate.documentId);
        if (!existing) {
          aggregateByDocument.set(candidate.documentId, {
            documentId: candidate.documentId,
            row: candidate.row,
            title: candidate.title,
            category: candidate.category,
            version: candidate.version,
            breadcrumbs: candidate.breadcrumbs,
            best: match,
            primaryBest: match,
            passages: [match],
            perspectiveBest: new Map([[perspectiveIndex, match]])
          });
          continue;
        }
        if (similarity > existing.best.similarity) existing.best = match;
        const existingPerspective = existing.perspectiveBest.get(perspectiveIndex);
        if (!existingPerspective || similarity > existingPerspective.similarity) {
          existing.perspectiveBest.set(perspectiveIndex, match);
        }
        if (perspectiveIndex === 0 && similarity > existing.primaryBest.similarity) {
          existing.primaryBest = match;
        }
        insertNeuralPassageMatch(existing.passages, match, 4);
      }
    }

    let results = [...aggregateByDocument.values()]
      .map((aggregate) => this.hitFromAggregate(aggregate, query))
      .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
      .slice(0, limit)
      .map((hit) => this.materializeHit(hit, options));

    // If the user pinned a version and there is no evidence, allow release expansion
    // without inventing equivalences: mark the version actually used explicitly.
    if (version && allowVersionExpansion) {
      const broaderResults = await this.search({ ...options, version: undefined, ibmiVersion: undefined, limit, skipVersionExpansion: true } as SearchOptions);
      const scopedTop = results[0];
      const broaderTop = broaderResults[0];
      const sameCanonicalTopic = Boolean(scopedTop?.canonicalTopicKey)
        && scopedTop?.canonicalTopicKey === broaderTop?.canonicalTopicKey;
      // If another version contains the same canonical topic, respect the requested
      // release even if cosine fluctuates. Expand only when the best global topic
      // differs and neurally beats the requested scope.
      if (broaderTop && (!scopedTop || (!sameCanonicalTopic && broaderTop.score > scopedTop.score))) results = broaderResults.map((hit) => ({
        ...hit,
        requestedVersionScopeExpansion: true,
        relevanceWarnings: [
          ...(hit.relevanceWarnings ?? []),
          `No evidence found in IBM i ${version}; showing available evidence from ${hit.version}.`
        ]
      }));
      if (results.some((hit) => hit.requestedVersionScopeExpansion)) {
        scopeExpansions.push({
          kind: "version",
          requestedScope: version,
          usedScope: results[0]?.version ?? "no evidence",
          topResultId: results[0]?.id,
          topResultTitle: results[0]?.title,
          reason: "Neural retrieval found more relevant evidence outside the requested release.",
          improvementHint: "Review documentary coverage and training examples for the requested release."
        });
      }
    }

    this.recordTrace("ibmi_docs_search", started, {
      query,
      semanticQueries: perspectives,
      resultCount: results.length,
      topResultId: results[0]?.id,
      topResultTitle: results[0]?.title,
      autoReadApplied: results.some((hit) => hit.autoReadApplied),
      followedReadCandidateIds: results.slice(0, 3).map((hit) => hit.id),
      scopeExpansions
    });
    return results;
  }

  /**
   * Builds the passage set that feeds the final answer. First retrieves with the
   * E5 bi-encoder from several perspectives, then lets the multilingual cross-encoder
   * read question and passage jointly.
   */
  private async selectNeuralAnswer(options: AssistOptions, question: string): Promise<NeuralAnswerSelection> {
    const requestedVersion = normalizeVersionOption(options.version ?? options.ibmiVersion);
    const contextualQuestion = composeNeuralQuestion(question, options.language, options.code);
    const perspectives = buildAssistQueryPerspectives(question, options.language, options.code);
    const baseQueryVectors = await embedTexts(
      perspectives.map((perspective) => semanticQueryText(perspective)),
      { localOnly: true, kind: "query" }
    );
    // Ensemble keeps two outputs from the same Transformer: general E5 geometry
    // and its IBM i query->corpus projection. Both views always participate and
    // the fine-tuned head governs the direct score.
    const foundationQueryVectors = await embedTexts(
      [semanticQueryText(composeNeuralQuestion(question, undefined, options.code))],
      { localOnly: true, kind: "query-foundation" }
    );
    const queryVectors = [...baseQueryVectors, ...foundationQueryVectors];
    perspectives.push(...foundationQueryVectors.map(() => contextualQuestion));
    if (!queryVectors.length) {
      return {
        candidates: [],
        directEmbeddingScore: 0,
        supported: false,
        topRerankerLogit: Number.NEGATIVE_INFINITY,
        topRerankerProbability: 0
      };
    }

    const requestedCategory = options.category?.trim();
    const corpusCandidates = this.getNeuralCandidates().filter((candidate) => {
      // All versions remain candidates. The cross-encoder receives release preference
      // and may retrieve another when the requested release lacks sufficiently useful evidence.
      if (requestedCategory && candidate.category !== requestedCategory) return false;
      return true;
    });
    type CandidatePoolEntry = {
      candidate: NeuralCandidate;
      directSimilarity: number;
      embeddingSimilarity: number;
      reciprocalRankScore: number;
      perspectiveRrfScores: number[];
      perspectiveSimilarities: number[];
      titleRelevanceLogit: number;
    };
    const buildCandidatePool = (scope: NeuralCandidate[]): Map<string, CandidatePoolEntry> => {
      const candidatePool = new Map<string, CandidatePoolEntry>();
      const titleRepresentatives = scope.filter((candidate) => candidate.chunkIndex === 0);
      for (let perspectiveIndex = 0; perspectiveIndex < queryVectors.length; perspectiveIndex += 1) {
        const vector = queryVectors[perspectiveIndex];
        // query->corpus projection governs; foundational E5 geometry
        // preserves general queries and adds coverage with lower weight.
        const perspectiveWeight = perspectiveIndex < baseQueryVectors.length ? 1 : 0.35;
        const rankings = [
          scope
            .map((candidate) => ({ candidate, similarity: neuralCosineSimilarity(vector, candidate.vector) }))
            .sort((left, right) => right.similarity - left.similarity)
            .slice(0, ANSWER_RETRIEVAL_PER_PERSPECTIVE),
          titleRepresentatives
            .map((candidate) => ({ candidate, similarity: neuralCosineSimilarity(vector, candidate.titleVector) }))
            .sort((left, right) => right.similarity - left.similarity)
            .slice(0, ANSWER_RETRIEVAL_PER_PERSPECTIVE)
        ];
        for (const ranked of rankings) {
          for (let rank = 0; rank < ranked.length; rank += 1) {
            const item = ranked[rank];
            const reciprocalRankScore = perspectiveWeight / (40 + rank + 1);
            const existing = candidatePool.get(item.candidate.chunkId);
            if (existing) {
              existing.reciprocalRankScore += reciprocalRankScore;
              existing.embeddingSimilarity = Math.max(existing.embeddingSimilarity, item.similarity);
              existing.perspectiveRrfScores[perspectiveIndex] += reciprocalRankScore;
              existing.perspectiveSimilarities[perspectiveIndex] = Math.max(
                existing.perspectiveSimilarities[perspectiveIndex],
                item.similarity
              );
              continue;
            }
            const perspectiveRrfScores = Array(queryVectors.length).fill(0) as number[];
            const perspectiveSimilarities = Array(queryVectors.length).fill(Number.NEGATIVE_INFINITY) as number[];
            perspectiveRrfScores[perspectiveIndex] = reciprocalRankScore;
            perspectiveSimilarities[perspectiveIndex] = item.similarity;
            candidatePool.set(item.candidate.chunkId, {
              candidate: item.candidate,
              // Head was trained specifically query->document. Its canonical score
              // compares the query with the document vector; a short chunk cannot
              // replace it via accidental similarity.
              directSimilarity: neuralCosineSimilarity(
                queryVectors[0], item.candidate.titleVector
              ),
              embeddingSimilarity: item.similarity,
              reciprocalRankScore,
              perspectiveRrfScores,
              perspectiveSimilarities,
              titleRelevanceLogit: Number.NEGATIVE_INFINITY
            });
          }
        }
      }
      return candidatePool;
    };

    // query->corpus head already performs the learned neural jump from intent to
    // real documents. Re-injecting candidate texts as new queries added thematic
    // drift, multiplied cost, and could displace the original question; canonical
    // path uses only complete views provided by the user.
    const globalCandidatePool = buildCandidatePool(corpusCandidates);
    const preferredCandidatePool = requestedVersion
      ? buildCandidatePool(corpusCandidates.filter((candidate) => candidate.version === requestedVersion))
      : undefined;
    const pooled = [...globalCandidatePool.values()]
      .sort((left, right) => right.reciprocalRankScore - left.reciprocalRankScore
        || right.embeddingSimilarity - left.embeddingSimilarity);
    const preferredPooled = preferredCandidatePool
      ? [...preferredCandidatePool.values()].sort((left, right) => right.reciprocalRankScore - left.reciprocalRankScore
        || right.embeddingSimilarity - left.embeddingSimilarity)
      : [];

    // query->corpus head was already trained against full document vectors. Its title
    // ranking is the canonical neural index; applying another cross-encoder to title
    // alone reintroduced bias toward visible words and duplicated inference before reading content.
    const titleFocusedRepresentatives = [...globalCandidatePool.values()]
      .filter((item) => item.candidate.chunkIndex === 0)
      .sort((left, right) => {
        // Full query governs title coverage. Facets are retrieved separately in RRF,
        // but using their max here could fill 512 slots with half-sentence matches
        // and push out the globally well-positioned answer for the request.
        const leftScore = neuralCosineSimilarity(baseQueryVectors[0], left.candidate.titleVector);
        const rightScore = neuralCosineSimilarity(baseQueryVectors[0], right.candidate.titleVector);
        return rightScore - leftScore;
      })
      .slice(0, ANSWER_TITLE_RERANK_LIMIT);
    const titleRepresentatives = uniqueCandidatesByCanonicalTopic(
      titleFocusedRepresentatives
    ).slice(0, ANSWER_TITLE_RERANK_LIMIT);
    // Bi-encoder discovers a broad neighborhood but must not pretend its similarity
    // is a second opinion. Cross-encoder reads the request and each candidate's
    // document identity jointly. This independent neural signal stabilizes compound
    // queries across ONNX backends without extracting keywords, commands, aliases, or manual categories.
    const titleRanking = await rerankPassages(
      composeNeuralRerankerQuestion(question, options.code),
      titleRepresentatives.map((item) => ({
        id: item.candidate.documentId,
        title: item.candidate.title,
        body: item.candidate.title,
        category: item.candidate.category,
        version: item.candidate.version,
        breadcrumbs: item.candidate.breadcrumbs
      })),
      { localOnly: true, maxLength: 96 }
    );
    const titleLogitByDocument = new Map(titleRanking.map((item) => [item.id, item.relevanceLogit]));
    for (const pool of [globalCandidatePool, preferredCandidatePool].filter(Boolean) as Array<Map<string, CandidatePoolEntry>>) {
      for (const item of pool.values()) {
        item.titleRelevanceLogit = titleLogitByDocument.get(item.candidate.documentId)
          ?? Number.NEGATIVE_INFINITY;
      }
    }
    const spanCoverageDocuments = new Set(
      titleRanking.slice(0, 12).map((item) => item.id)
    );
    const titleMetadataByDocument = new Map(
      [...globalCandidatePool.values()]
        .filter((item) => item.candidate.chunkIndex === 0)
        .map((item) => [item.candidate.documentId, item] as const)
    );
    // Keep order decided by title cross-encoder. Filtering the prior RRF pool
    // accidentally kept its original order and could evict from top N the document
    // the reranker had just promoted.
    const titleCoveragePool = titleRanking
      .slice(0, ANSWER_TITLE_COVERAGE_LIMIT)
      .map((item) => titleMetadataByDocument.get(item.id))
      .filter((item): item is CandidatePoolEntry => Boolean(item));
    const directEmbeddingScore = pooled.reduce(
      (best, item) => Math.max(best, item.directSimilarity),
      0
    );
    const concisePool = pooled.filter((item) => {
        const length = normalizeCorpusPassage(item.candidate.body).length;
        return length >= 8 && length <= 280;
      });
    // Keep several neural views from the same pool so a brief direct passage is not
    // excluded just because another perspective produced a longer document with a marginally higher score.
    const concise = uniqueCandidatesByChunk([
      ...concisePool.slice(0, 6),
      ...[...concisePool].sort((left, right) => right.embeddingSimilarity - left.embeddingSimilarity).slice(0, 6),
      ...[...concisePool].sort((left, right) => right.directSimilarity - left.directSimilarity).slice(0, 6)
    ]);
    const preferredVersionPool = requestedVersion
      ? preferredPooled.slice(0, ANSWER_RERANK_LIMIT)
      : [];
    const perspectiveFocusedPool = baseQueryVectors.flatMap((_, perspectiveIndex) =>
      [...pooled]
        .sort((left, right) =>
          (right.perspectiveRrfScores[perspectiveIndex] ?? 0)
          - (left.perspectiveRrfScores[perspectiveIndex] ?? 0)
        )
        .slice(0, 12)
    );
    const globalRerankPool = uniqueCandidatesByChunk([
      ...perspectiveFocusedPool,
      ...titleCoveragePool.slice(0, ANSWER_BODY_TITLE_COVERAGE_LIMIT),
      ...concise,
      ...pooled.slice(0, 24),
      ...[...pooled].sort((left, right) => right.directSimilarity - left.directSimilarity).slice(0, 32),
      ...[...pooled].sort((left, right) => right.embeddingSimilarity - left.embeddingSimilarity).slice(0, 32)
    ])
      .slice(0, ANSWER_RERANK_LIMIT);
    const rerankCandidatePool = async (
      pool: typeof globalRerankPool
    ): Promise<NeuralAnswerCandidate[]> => {
      // Cross-encoder must decide from the real request. A short hint like "CLLE" helps
      // broaden retrieval, but concatenating it as part of the question can dominate
      // logits and favor any page mentioning that environment. Code keeps semantic value
      // because it is part of the problem the user wants to solve.
      const rerankerQuestion = requestedVersion
        ? `${composeNeuralRerankerQuestion(question, options.code)}\n\nPreferred IBM i version: ${requestedVersion}`
        : composeNeuralRerankerQuestion(question, options.code);
      const reranked = await rerankPassages(
        rerankerQuestion,
        pool.map((item) => ({
          id: item.candidate.chunkId,
          title: item.candidate.title,
          body: normalizeCorpusPassage(item.candidate.body, false),
          category: item.candidate.category,
          version: item.candidate.version,
          breadcrumbs: item.candidate.breadcrumbs
        })),
        { localOnly: true, maxLength: 384 }
      );
      const metadataByChunk = new Map(pool.map((item) => [item.candidate.chunkId, item]));
      const globalLogitByChunk = new Map(reranked.map((item) => [item.id, item.relevanceLogit]));
      const perspectiveLogitsByChunk = new Map(
        pool.map((item) => [
          item.candidate.chunkId,
          Array.from({ length: baseQueryVectors.length }, (_, index) =>
            index === 0
              ? globalLogitByChunk.get(item.candidate.chunkId) ?? Number.NEGATIVE_INFINITY
              : Number.NEGATIVE_INFINITY
          )
        ])
      );

      // Each semantic perspective re-reads its strongest candidates with the cross-encoder.
      // This covers compound requests without delegating sub-queries to the agent and
      // without inferring components via words, regex, or predefined categories.
      // First perspective matches the global read already computed.
      // Only additional code context needs a second inference.
      for (let perspectiveIndex = 1; perspectiveIndex < baseQueryVectors.length; perspectiveIndex += 1) {
        const perspectivePool = [...pool]
          .sort((left, right) =>
            (right.perspectiveRrfScores[perspectiveIndex] ?? 0)
            - (left.perspectiveRrfScores[perspectiveIndex] ?? 0)
          )
          .slice(0, ANSWER_PERSPECTIVE_RERANK_LIMIT);
        const perspectiveRanking = await rerankPassages(
          perspectives[perspectiveIndex] ?? rerankerQuestion,
          perspectivePool.map((item) => ({
            id: item.candidate.chunkId,
            title: item.candidate.title,
            body: normalizeCorpusPassage(item.candidate.body, false),
            category: item.candidate.category,
            version: item.candidate.version,
            breadcrumbs: item.candidate.breadcrumbs
          })),
          { localOnly: true, maxLength: 192 }
        );
        for (const item of perspectiveRanking) {
          const logits = perspectiveLogitsByChunk.get(item.id);
          if (logits) logits[perspectiveIndex] = item.relevanceLogit;
        }
      }
      const materialized = reranked.map((item): NeuralAnswerCandidate => {
        const metadata = metadataByChunk.get(item.id);
        if (!metadata) throw new Error(`Neural metadata not found for passage ${item.id}.`);
        return {
          ...item,
          // Model receives a normalized version with path metadata, but the public
          // answer is composed from the original document body to clean headers without losing structure.
          body: metadata.candidate.body,
          candidate: metadata.candidate,
          directSimilarity: metadata.directSimilarity,
          embeddingSimilarity: metadata.embeddingSimilarity,
          reciprocalRankScore: metadata.reciprocalRankScore,
          perspectiveRrfScores: metadata.perspectiveRrfScores,
          perspectiveSimilarities: metadata.perspectiveSimilarities,
          perspectiveRerankerLogits: perspectiveLogitsByChunk.get(metadata.candidate.chunkId)
            ?? Array(baseQueryVectors.length).fill(Number.NEGATIVE_INFINITY),
          basePerspectiveCount: baseQueryVectors.length,
          titleRelevanceLogit: metadata.titleRelevanceLogit,
          neuralConsensusScore: 0
        };
      });

      // A relevant page may contain the decisive condition at the end of the first block.
      // Sentence windows are created only for documents that already passed two neural
      // retrievers (vector + title) and reranked with the same cross-encoder. This expansion
      // uses no words, regex, categories, or hand-coded answers.
      const spanMetadata = new Map<string, { metadata: CandidatePoolEntry; body: string }>();
      for (const metadata of pool) {
        if (metadata.candidate.chunkIndex !== 0
          || !spanCoverageDocuments.has(metadata.candidate.documentId)) continue;
        const spans = buildNeuralPassageWindows(metadata.candidate.body);
        spans.forEach((body, index) => {
          const id = `${metadata.candidate.chunkId}::semantic-span:${index}`;
          spanMetadata.set(id, { metadata, body });
        });
      }
      if (spanMetadata.size) {
        const spanRanking = await rerankPassages(
          rerankerQuestion,
          [...spanMetadata.entries()].map(([id, span]) => ({
            id,
            title: span.metadata.candidate.title,
            body: span.body,
            category: span.metadata.candidate.category,
            version: span.metadata.candidate.version,
            breadcrumbs: span.metadata.candidate.breadcrumbs
          })),
          { localOnly: true, maxLength: 192 }
        );
        materialized.push(...spanRanking.map((item): NeuralAnswerCandidate => {
          const span = spanMetadata.get(item.id);
          if (!span) throw new Error(`Neural metadata not found for span ${item.id}.`);
          return {
            ...item,
            body: span.body,
            candidate: span.metadata.candidate,
            directSimilarity: span.metadata.directSimilarity,
            embeddingSimilarity: span.metadata.embeddingSimilarity,
            reciprocalRankScore: span.metadata.reciprocalRankScore,
            perspectiveRrfScores: span.metadata.perspectiveRrfScores,
            perspectiveSimilarities: span.metadata.perspectiveSimilarities,
            perspectiveRerankerLogits: perspectiveLogitsByChunk.get(span.metadata.candidate.chunkId)
              ?? Array(baseQueryVectors.length).fill(Number.NEGATIVE_INFINITY),
            basePerspectiveCount: baseQueryVectors.length,
            titleRelevanceLogit: span.metadata.titleRelevanceLogit,
            neuralConsensusScore: 0
          };
        }));
      }
      // Title is only for discovering candidate documents. Evidence and in/out-of-domain
      // decision always go through question-passage cross-encoder; a thematically similar
      // title cannot alone become a supported answer.
      const rerankerStats = numericDistribution(materialized.map((item) => item.relevanceLogit));
      const retrievalStats = numericDistribution(materialized.map((item) => item.reciprocalRankScore));
      const directStats = numericDistribution(materialized.map((item) => item.directSimilarity));
      const titleStats = numericDistribution(materialized
        .map((item) => item.titleRelevanceLogit)
        .filter(Number.isFinite));
      for (const item of materialized) {
        // Both components are neural outputs. Standardizing them prevents arbitrary logit
        // scale from canceling consensus from fine-tuned Transformer perspectives, or vice versa.
        // query->corpus head provides global neighborhood learned against 7,027 documents.
        // Two cross-encoders corroborate document identity and content separately, avoiding one
        // scale or backend numeric difference from governing the whole selection.
        item.neuralConsensusScore = (zScore(item.directSimilarity, directStats) * 1.5)
          + zScore(item.reciprocalRankScore, retrievalStats)
          + zScore(item.relevanceLogit, rerankerStats)
          + (Number.isFinite(item.titleRelevanceLogit)
            ? zScore(item.titleRelevanceLogit, titleStats) * 0.5
            : 0);
      }
      const pureRerankerTop = materialized[0];
      materialized.sort((left, right) => right.neuralConsensusScore - left.neuralConsensusScore
        || right.relevanceLogit - left.relevanceLogit);
      const consensusTop = materialized[0];
      // Ensemble cannot replace evidence the cross-encoder considers much stronger with
      // another several logits worse. This guardrail is statistical and cross-cutting;
      // it does not depend on IBM i terms or classes.
      if (pureRerankerTop && consensusTop
        && pureRerankerTop.relevanceLogit - consensusTop.relevanceLogit > 2) {
        return [pureRerankerTop, ...materialized.filter((item) => item.id !== pureRerankerTop.id)];
      }
      return materialized;
    };
    let candidates = await rerankCandidatePool(
      preferredVersionPool.length ? preferredVersionPool : globalRerankPool
    );
    const preferredCandidate = requestedVersion
      ? candidates.find((candidate) => candidate.version === requestedVersion
        && candidate.relevanceLogit >= MIN_NEURAL_SUPPORT_LOGIT)
      : undefined;
    if (preferredCandidate) {
      candidates = [
        preferredCandidate,
        ...candidates.filter((candidate) => candidate.id !== preferredCandidate.id)
      ];
    }
    // Weak thematic match in requested release must not block a much more precise
    // definition available in another release. Decision compares logits from the same
    // cross-encoder; no terms or categories.
    if (requestedVersion && preferredVersionPool.length
      && (!preferredCandidate || candidates[0].relevanceLogit < MIN_NEURAL_SUPPORT_LOGIT)) {
      const globalCandidates = await rerankCandidatePool(globalRerankPool);
      const preferredTopLogit = candidates[0]?.relevanceLogit ?? Number.NEGATIVE_INFINITY;
      const globalTopLogit = globalCandidates[0]?.relevanceLogit ?? Number.NEGATIVE_INFINITY;
      if (!preferredCandidate || globalTopLogit > preferredTopLogit + 0.5) {
        candidates = globalCandidates;
      }
    }

    candidates = candidates.filter((candidate) => compactAnswerPassage(candidate.body, 900).length >= 3);
    // Explicitly requested version governs selection when its best passage passes the
    // same neural gate. Only then reorder; if support is insufficient, keep global
    // retrieval and the answer identifies the release actually used.
    const selectedDirectEmbeddingScore = candidates[0]?.directSimilarity ?? directEmbeddingScore;
    const topRerankerLogit = candidates[0]?.relevanceLogit ?? Number.NEGATIVE_INFINITY;
    const topRerankerProbability = candidates[0]?.relevanceProbability ?? 0;
    // Support requires consensus between two networks trained with different objectives:
    // cross-encoder must validate the passage and chosen document must stay within the
    // query->corpus head's main neighborhood. This numeric calibration prevents accidental
    // cross-encoder association from turning an off-corpus request into an IBM i answer.
    const maximumCandidateDirectScore = candidates.reduce(
      (maximum, candidate) => Math.max(maximum, candidate.directSimilarity),
      0
    );
    const neuralAgreementRatio = maximumCandidateDirectScore > 0
      ? selectedDirectEmbeddingScore / maximumCandidateDirectScore
      : 0;
    const strongestRerankerCandidate = candidates.reduce<NeuralAnswerCandidate | undefined>(
      (strongest, candidate) => !strongest || candidate.relevanceLogit > strongest.relevanceLogit
        ? candidate
        : strongest,
      undefined
    );
    const strongestRerankerAgreement = strongestRerankerCandidate && maximumCandidateDirectScore > 0
      ? strongestRerankerCandidate.directSimilarity / maximumCandidateDirectScore
      : 0;
    const selectedCanonicalTopic = String(candidates[0]?.candidate.row.canonical_topic_key
      || candidates[0]?.candidate.documentId
      || "");
    const strongestCanonicalTopic = String(strongestRerankerCandidate?.candidate.row.canonical_topic_key
      || strongestRerankerCandidate?.candidate.documentId
      || "");
    // Weak evidence is accepted only when the neural ensemble finds corroboration across
    // more than one documentary topic. Versions and spans are deduplicated by canonical key;
    // no words, aliases, categories, or commands are inspected. This prevents many clips of the
    // same false positive from appearing as independent consensus.
    const corroborationLogitFloor = Math.max(topRerankerLogit - 0.75, -1.5);
    const corroborationDirectFloor = selectedDirectEmbeddingScore * 0.75;
    const corroboratingTopics = new Set(candidates
      .filter((candidate) => candidate.relevanceLogit >= corroborationLogitFloor
        && candidate.directSimilarity >= corroborationDirectFloor)
      .map((candidate) => String(candidate.candidate.row.canonical_topic_key
        || candidate.candidate.documentId)));
    const selectedStrongSupport = topRerankerLogit >= 1;
    const alternativeStrongSupport = Boolean(strongestRerankerCandidate
      && strongestRerankerCandidate.relevanceLogit >= 1.5
      && strongestRerankerAgreement >= 0.75
      && selectedCanonicalTopic
      && strongestCanonicalTopic === selectedCanonicalTopic);
    const supported = selectedStrongSupport || alternativeStrongSupport
      || (topRerankerLogit >= MIN_NEURAL_CORROBORATION_LOGIT
        && selectedDirectEmbeddingScore >= MIN_NEURAL_CORROBORATION_SIMILARITY
        && neuralAgreementRatio >= 0.9
        && corroboratingTopics.size >= 2);

    return {
      candidates,
      directEmbeddingScore: selectedDirectEmbeddingScore,
      supported,
      topRerankerLogit,
      topRerankerProbability
    };
  }

  private hitFromAnswerCandidate(item: NeuralAnswerCandidate, query: string): SearchHit {
    const hit = this.hitFromDocumentRow(item.candidate.row, query, roundScore(item.relevanceProbability * 100));
    return {
      ...hit,
      snippet: compactAnswerPassage(item.body, 900),
      semanticScore: roundScore(item.directSimilarity),
      matchReasons: [
        `cross-encoder=${roundScore(item.relevanceLogit)}`,
        `direct embedding=${roundScore(item.directSimilarity)}`,
        `multi-perspective embedding=${roundScore(item.embeddingSimilarity)}`,
        `RRF consensus=${roundScore(item.reciprocalRankScore)}`,
        `title reranker=${roundScore(item.titleRelevanceLogit)}`,
        `neural ensemble=${roundScore(item.neuralConsensusScore)}`
      ]
    };
  }

  read(id: string): ReadResult | null {
    const started = Date.now();
    const row = this.db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as Row | undefined;
    if (!row) {
      this.recordTrace("ibmi_docs_read", started, { id, resultCount: 0 });
      return null;
    }
    const content = this.readNormalizedText(row);
    const result: ReadResult = {
      id: String(row.id),
      title: String(row.title),
      snippet: makeSnippet(content, "", 520),
      score: 1,
      sourceKind: String(row.source_kind) as SourceKind,
      sourceId: String(row.source_id),
      version: String(row.version),
      category: String(row.category),
      canonicalUrl: String(row.canonical_url),
      breadcrumbs: parseStringArray(row.breadcrumbs_json),
      textLength: Number(row.text_length ?? content.length),
      sha256: String(row.sha256),
      content,
      sections: this.sectionsForDocument(String(row.id), content),
      documentKind: normalizeDocumentKind(row.document_kind),
      canonicalTopicKey: String(row.canonical_topic_key ?? "")
    };
    result.sectionsPreview = result.sections?.slice(0, 6);
    this.recordTrace("ibmi_docs_read", started, { id, resultCount: 1, topResultId: result.id, topResultTitle: result.title });
    return result;
  }

  sections(id: string): { topic: ReadResult | null; sections: TopicSection[] } {
    const started = Date.now();
    const topic = this.read(id);
    const sections = topic?.sections ?? [];
    this.recordTrace("ibmi_docs_sections", started, { id, resultCount: sections.length, topResultId: topic?.id, topResultTitle: topic?.title });
    return { topic, sections };
  }

  async assist(options: AssistOptions): Promise<AssistResult> {
    const started = Date.now();
    const question = String(options.question ?? options.query ?? "").trim();
    if (!question) throw new Error("Question cannot be empty.");
    assertInputLength(question, "Question", MAX_QUESTION_CHARS);
    assertInputLength(options.code, "Code", MAX_CODE_CHARS);
    assertInputLength(options.language, "Language", MAX_LABEL_CHARS);
    assertInputLength(options.version, "Version", MAX_LABEL_CHARS);
    assertInputLength(options.category, "Category", MAX_LABEL_CHARS);
    const depth = options.depth ?? "standard";
    const defaultLimit = depth === "deep" ? 8 : depth === "concise" ? 4 : 6;
    const limit = clamp(options.limit, defaultLimit, 1, 12);
    const sectionLimit = depth === "deep" ? 8 : depth === "concise" ? 3 : 5;
    const retrievalQuestion = augmentQuestionForResponseLocale(question, options.responseLocale);
    const contextualQuestion = composeNeuralQuestion(retrievalQuestion, options.language, options.code);
    const queryPerspectives = buildAssistQueryPerspectives(retrievalQuestion, options.language, options.code);
    const answerSelection = await this.selectNeuralAnswer(options, retrievalQuestion);
    const answerHits = answerSelection.candidates
      .slice(0, Math.max(limit * 2, 8))
      .map((candidate) => this.hitFromAnswerCandidate(candidate, question));
    const evidence = answerHits.slice(0, limit * 2);
    const responseCandidates = selectResponseCandidates(
      answerSelection.candidates,
      depth === "deep" ? 4 : 3
    );
    const selectedByDocument = new Map<string, NeuralAnswerCandidate>();
    for (const candidate of responseCandidates) {
      if (!selectedByDocument.has(candidate.candidate.documentId)) {
        selectedByDocument.set(candidate.candidate.documentId, candidate);
      }
    }
    const selectedPairs = [...selectedByDocument.values()]
      .map((candidate) => ({ candidate, read: this.read(candidate.candidate.documentId) }))
      .filter((pair): pair is { candidate: NeuralAnswerCandidate; read: ReadResult } => Boolean(pair.read));
    const reads = selectedPairs.map((pair) =>
      toReadSummary(pair.read, question, sectionLimit, compactAnswerPassage(pair.candidate.body, 900))
    );
    const sections = selectedPairs.map((pair) => ({
      id: pair.read.id,
      title: pair.read.title,
      sections: (pair.read.sections ?? []).slice(0, sectionLimit)
    }));
    const citations = selectedPairs.map((pair) => readToCitation(pair.read, pair.read.sections?.[0]?.title));
    const warnings = answerSelection.supported
      ? []
      : ["Recovered neural evidence does not exceed the combined relevance threshold."];
    const coverage = buildNeuralCoverage({
      evidence,
      reads,
      sections,
      warnings,
      directEmbeddingScore: answerSelection.directEmbeddingScore,
      rerankerLogit: answerSelection.topRerankerLogit,
      supported: answerSelection.supported
    });
    const confidence = !answerSelection.supported
      ? "baja"
      : answerSelection.topRerankerLogit >= -2
        ? "alta"
        : "media";
    const retrievalHop: AssistRetrievalHop = {
      axis: "primary",
      query: contextualQuestion,
      reason: "Multi-view neural retrieval and reranking over the full vector index.",
      status: "executed",
      resultCount: answerSelection.candidates.length,
      readCount: reads.length,
      sectionCount: sections.reduce((total, topic) => total + topic.sections.length, 0),
      evidenceIds: evidence.map((hit) => hit.id).slice(0, 10),
      warnings
    };
    const retrievalPlan: AssistRetrievalPlan = {
      strategy: "single-pass",
      axes: queryPerspectives.length > 1 ? ["primary", "semantic-variant"] : ["primary"],
      initialQueries: queryPerspectives,
      followUpQueries: [],
      hops: [retrievalHop],
      coverageGaps: coverage.missingTechnicalTerms
    };
    const taskPlan: AssistTaskPlan = {
      family: "neural_retrieval",
      summary: "Local neural retrieval over the IBM i corpus without manual decision classes, anchors, or rules.",
      primaryLanguage: options.language,
      requiredEvidence: NEURAL_POLICY.requiredEvidence,
      retrievalAxes: retrievalPlan.axes,
      responseTemplate: "Compact final answer backed by neural retrieval and reranking.",
      minimumCoverage: "exploratory"
    };
    const requestedVersion = normalizeVersionOption(options.version ?? options.ibmiVersion);
    const answer = renderFinalAgentAnswer({
      supported: answerSelection.supported,
      candidates: responseCandidates,
      requestedVersion
    });
    const specificFindings = responseCandidates.map((candidate) => compactAnswerPassage(candidate.body, 900));
    const executiveSummary = [answer];
    const implementationSteps: string[] = [];
    const validationChecklist: string[] = [];
    const workflow: WorkflowStage[] = [
      {
        tool: "ibmi_docs_neural_retrieval",
        reason: "Encode several contextual views and retrieve candidates across all corpus vectors.",
        status: answerSelection.candidates.length ? "executed" : "skipped",
        evidenceIds: evidence.map((hit) => hit.id).slice(0, 12),
        outputSummary: `${answerSelection.candidates.length} neural candidate(s).`
      },
      {
        tool: "ibmi_docs_neural_reranker",
        reason: "Jointly read the query and candidate passages with a multilingual cross-encoder.",
        status: answerSelection.candidates.length ? "executed" : "skipped",
        evidenceIds: answerSelection.candidates.slice(0, 12).map((candidate) => candidate.candidate.documentId),
        outputSummary: `${answerSelection.candidates.length} reranked passage(s); supported=${answerSelection.supported}.`
      },
      {
        tool: "ibmi_docs_read",
        reason: "Materialize full documents so the agent does not need another tool call.",
        status: reads.length ? "executed" : "skipped",
        evidenceIds: reads.map((read) => read.id).slice(0, 12),
        outputSummary: `${reads.length} read(s).`
      },
      {
        tool: "ibmi_docs_sections",
        reason: "Attach precomputed sections from the data pack.",
        status: sections.some((topic) => topic.sections.length) ? "executed" : "skipped",
        evidenceIds: sections.map((topic) => topic.id).slice(0, 12),
        outputSummary: `${sections.reduce((total, topic) => total + topic.sections.length, 0)} section(s).`
      }
    ];

    const result: AssistResult = {
      question,
      intent: "neural_retrieval",
      confidence,
      taskPlan,
      answer,
      executiveSummary,
      specificFindings,
      implementationSteps,
      validationChecklist,
      relevance: {
        directEmbeddingScore: roundScore(answerSelection.directEmbeddingScore),
        rerankerLogit: roundScore(answerSelection.topRerankerLogit),
        rerankerProbability: roundScore(answerSelection.topRerankerProbability),
        supported: answerSelection.supported,
        selectedPassageIds: responseCandidates.map((candidate) => candidate.id)
      },
      coverage,
      retrievalPlan,
      workflow,
      evidence,
      reads,
      sections,
      citations,
      warnings
    };
    const primaryVersion = responseCandidates[0]?.candidate.version;
    const scopeExpansions: TraceScopeExpansion[] = requestedVersion && primaryVersion && requestedVersion !== primaryVersion
      ? [{
          kind: "version",
          requestedScope: requestedVersion,
          usedScope: primaryVersion,
          topResultId: responseCandidates[0]?.candidate.documentId,
          topResultTitle: responseCandidates[0]?.candidate.title,
          reason: "The neural answer needed evidence from another release to stay relevant.",
          improvementHint: "Expand coverage and training examples for the requested release."
        }]
      : [];
    this.recordTrace("ibmi_docs_assist", started, {
      query: question,
      intent: "neural_retrieval",
      resultCount: evidence.length,
      topResultId: evidence[0]?.id,
      topResultTitle: evidence[0]?.title,
      scopeExpansions
    });
    return result;
  }

  related(id: string, options: RelatedOptions = {}): RelatedDocuments {
    const topic = this.read(id);
    if (!topic) return { topic: null, equivalentVersions: [], related: [] };
    const limit = clamp(options.limit, 8, 1, 20);
    const equivalents = topic.canonicalTopicKey
      ? this.db.prepare("SELECT * FROM documents WHERE canonical_topic_key = ? AND id <> ? LIMIT ?").all(topic.canonicalTopicKey, topic.id, limit) as Row[]
      : [];
    return { topic, equivalentVersions: equivalents.map((row) => this.hitFromDocumentRow(row, topic.title, 1)), related: [] };
  }

  async explainRanking(options: RankingExplanationOptions): Promise<RankingExplanation> {
    const results = await this.search({ ...options, limit: options.top ?? options.limit ?? 5 });
    return {
      query: options.query,
      semanticQueries: buildNeuralQueryPerspectives(options.query),
      results: results.map((hit) => ({
        hit,
        reasons: hit.matchReasons ?? [],
        taxonomy: hit.taxonomy ?? { kind: "general", label: "Neural retrieval", confidence: hit.semanticScore ?? 0, signals: [] },
        semanticScore: hit.semanticScore ?? 0,
        documentKind: hit.documentKind,
        canonicalTopicKey: hit.canonicalTopicKey,
        relevanceWarnings: hit.relevanceWarnings
      }))
    };
  }

  async reportQuery(options: QueryReportOptions): Promise<QueryReport> {
    const ranking = await this.explainRanking(options);
    const results = ranking.results.map((entry) => entry.hit);
    const top = results[0];
    const pass = Boolean(
      (!options.expectedTitle || top?.title.includes(options.expectedTitle))
      && (!options.expectedId || top?.id === options.expectedId)
    );
    return {
      generatedAt: new Date().toISOString(),
      query: options.query,
      options,
      diagnostics: {
        topResultTitle: top?.title,
        topResultId: top?.id,
        pass,
        warnings: top?.relevanceWarnings ?? []
      },
      results,
      ranking,
      issueMarkdown: [
        "# IBM i Docs search report",
        "",
        `Query: ${options.query}`,
        `Top result: ${top ? `${top.title} (${top.id})` : "no result"}`,
        `Meets expectation: ${pass}`,
        "",
        ...results.map((hit, index) => `${index + 1}. ${hit.title} [${hit.version}/${hit.category}] score=${hit.score}`)
      ].join("\n")
    };
  }

  categories(): CategoryDiagnostics {
    return {
      categories: this.distinctValues("documents", "category"),
      versions: this.distinctValues("documents", "version"),
      sources: this.distinctValues("documents", "source_kind"),
      byCategory: this.countBy("category"),
      byVersion: this.countBy("version"),
      bySource: this.countBy("source_kind")
    };
  }

  packDiagnostics(): PackDiagnostics {
    const manifest = this.manifest();
    const rows = this.db.prepare("SELECT normalized_text_path FROM documents").all() as Array<{ normalized_text_path: string }>;
    let missingFiles = 0;
    const longPaths: string[] = [];
    const anomalies: string[] = [];
    for (const row of rows) {
      try {
        const fullPath = resolveContainedExistingPath(this.packDir, String(row.normalized_text_path));
        if (fullPath.length > 240) longPaths.push(fullPath);
      } catch (error) {
        missingFiles += 1;
        if (anomalies.length < 50) anomalies.push(error instanceof Error ? error.message : String(error));
      }
    }
    const vectorCoverage = this.vectorCoverageDiagnostics();
    return {
      ok: missingFiles === 0 && vectorCoverage.ok,
      packDir: this.packDir,
      corpusVersion: manifest.corpusVersion,
      documents: this.scalarNumber("SELECT COUNT(*) FROM documents"),
      chunks: this.scalarNumber("SELECT COUNT(*) FROM chunks"),
      vectorCoverage,
      missingFiles,
      checkedFiles: rows.length,
      longPaths,
      anomalies,
      runtimeDependency: "No RDi, no Eclipse Help, no local RDi endpoint"
    };
  }

  qualityReport(): QualityReport {
    const diagnostics = this.categories();
    const manifest = this.manifest();
    const shortRows = this.db.prepare("SELECT id,title,text_length,category,version FROM documents WHERE text_length < 300 LIMIT 50").all() as Row[];
    const duplicateTitles = this.db.prepare(`
      SELECT title, COUNT(*) AS count, GROUP_CONCAT(DISTINCT version) AS versions
      FROM documents GROUP BY title HAVING COUNT(*) > 1 ORDER BY count DESC, title LIMIT 100
    `).all() as Row[];
    const duplicateTitlesSameVersion = this.db.prepare(`
      SELECT title, version, COUNT(*) AS count, GROUP_CONCAT(DISTINCT category) AS categories
      FROM documents
      GROUP BY title, version, category, sha256
      HAVING COUNT(*) > 1
      ORDER BY count DESC, title LIMIT 100
    `).all() as Row[];
    const duplicateCanonicalTopics = this.db.prepare(`
      SELECT canonical_topic_key, COUNT(*) AS count,
             GROUP_CONCAT(DISTINCT title) AS titles, GROUP_CONCAT(DISTINCT version) AS versions
      FROM documents
      WHERE COALESCE(canonical_topic_key, '') <> ''
      GROUP BY canonical_topic_key
      HAVING COUNT(*) > COUNT(DISTINCT version)
      ORDER BY count DESC LIMIT 100
    `).all() as Row[];
    const categoryCounts = Object.entries(diagnostics.byCategory);
    const sparseThreshold = Math.max(5, Math.floor(this.scalarNumber("SELECT COUNT(*) FROM documents") * 0.001));
    const vectorCoverage = this.vectorCoverageDiagnostics();
    const packDiagnostics = this.packDiagnostics();
    const sameVersionKeys = new Set(duplicateTitlesSameVersion.map((row) => `${String(row.title)}\u0000${String(row.version)}`));
    const documentCount = this.scalarNumber("SELECT COUNT(*) FROM documents");
    const shortDocumentCount = this.scalarNumber("SELECT COUNT(*) FROM documents WHERE text_length < 300");
    const stubCount = this.countDocumentKind("stub");
    const declaredCategoryCounts = ((manifest.coverage as { byCategory?: Record<string, number> }).byCategory ?? {});
    const declaredCategories = Object.entries(declaredCategoryCounts);
    const consistentDeclaredCategories = declaredCategories.filter(([category, count]) =>
      diagnostics.byCategory[category] === Number(count)
    ).length;
    const substantialCategoryCount = Object.values(diagnostics.byCategory)
      .filter((count) => count >= QUALITY_MIN_DOCUMENTS_PER_SUBSTANTIAL_CATEGORY).length;
    const qualityChecks: QualityReport["qualityPolicy"]["checks"] = [
      {
        name: "vector-and-physical-integrity",
        ok: vectorCoverage.ok && packDiagnostics.ok,
        actual: vectorCoverage.ok && packDiagnostics.ok ? 1 : 0,
        threshold: 1,
        operator: "eq",
        detail: "SQLite, vectors, and normalized files must be intact."
      },
      {
        name: "minimum-document-volume",
        ok: documentCount >= QUALITY_MIN_DOCUMENTS,
        actual: documentCount,
        threshold: QUALITY_MIN_DOCUMENTS,
        operator: "gte",
        detail: "Avoid accidentally publishing a partial corpus."
      },
      {
        name: "exact-duplicates-same-version",
        ok: duplicateTitlesSameVersion.length === 0,
        actual: duplicateTitlesSameVersion.length,
        threshold: 0,
        operator: "eq",
        detail: "Exact duplicates within the same version and category are not allowed."
      },
      {
        name: "categories-consistent-with-manifest",
        ok: declaredCategories.length > 0 && consistentDeclaredCategories === declaredCategories.length,
        actual: consistentDeclaredCategories,
        threshold: declaredCategories.length,
        operator: "eq",
        detail: "SQLite category coverage must match the contract published in manifest.json."
      },
      {
        name: "categories-with-substantial-coverage",
        ok: substantialCategoryCount >= QUALITY_MIN_SUBSTANTIAL_CATEGORIES,
        actual: substantialCategoryCount,
        threshold: QUALITY_MIN_SUBSTANTIAL_CATEGORIES,
        operator: "gte",
        detail: `At least ${QUALITY_MIN_SUBSTANTIAL_CATEGORIES} categories must keep ${QUALITY_MIN_DOCUMENTS_PER_SUBSTANTIAL_CATEGORY} documents or more.`
      },
      {
        name: "maximum-stub-rate",
        ok: documentCount > 0 && stubCount / documentCount <= QUALITY_MAX_STUB_RATE,
        actual: documentCount > 0 ? stubCount / documentCount : 1,
        threshold: QUALITY_MAX_STUB_RATE,
        operator: "lte",
        detail: "Limits pages without enough content to answer."
      },
      {
        name: "maximum-short-document-rate",
        ok: documentCount > 0 && shortDocumentCount / documentCount <= QUALITY_MAX_SHORT_DOCUMENT_RATE,
        actual: documentCount > 0 ? shortDocumentCount / documentCount : 1,
        threshold: QUALITY_MAX_SHORT_DOCUMENT_RATE,
        operator: "lte",
        detail: "Controls normalizer degradations or incomplete crawls."
      },
      ...QUALITY_REQUIRED_RELEASES.map((release) => ({
        name: `ibm-i-${release}-coverage`,
        ok: (diagnostics.byVersion[release] ?? 0) >= QUALITY_MIN_DOCUMENTS_PER_IBM_I_RELEASE,
        actual: diagnostics.byVersion[release] ?? 0,
        threshold: QUALITY_MIN_DOCUMENTS_PER_IBM_I_RELEASE,
        operator: "gte" as const,
        detail: `IBM i ${release} must keep minimum documentary coverage.`
      }))
    ];
    const qualityPolicy = {
      ok: qualityChecks.every((check) => check.ok),
      checks: qualityChecks,
      failedChecks: qualityChecks.filter((check) => !check.ok).map((check) => check.name)
    };
    return {
      ok: qualityPolicy.ok,
      generatedAt: new Date().toISOString(),
      corpusVersion: manifest.corpusVersion,
      documents: documentCount,
      chunks: this.scalarNumber("SELECT COUNT(*) FROM chunks"),
      vectorCoverage,
      coverage: diagnostics,
      shortDocuments: shortRows.map((row) => ({ id: String(row.id), title: String(row.title), textLength: Number(row.text_length), category: String(row.category), version: String(row.version) })),
      duplicateTitles: duplicateTitles.map((row) => ({
        title: String(row.title),
        count: Number(row.count),
        versions: splitSqliteList(row.versions)
      })),
      duplicateTitlesSameVersion: duplicateTitlesSameVersion.map((row) => ({
        title: String(row.title),
        count: Number(row.count),
        version: String(row.version),
        categories: splitSqliteList(row.categories)
      })),
      duplicateTitlesCrossVersionExpected: duplicateTitles
        .filter((row) => splitSqliteList(row.versions).length > 1
          && !splitSqliteList(row.versions).some((version) => sameVersionKeys.has(`${String(row.title)}\u0000${version}`)))
        .map((row) => ({ title: String(row.title), count: Number(row.count), versions: splitSqliteList(row.versions) })),
      duplicateCanonicalTopics: duplicateCanonicalTopics.map((row) => ({
        canonicalTopicKey: String(row.canonical_topic_key),
        count: Number(row.count),
        titles: splitSqliteList(row.titles),
        versions: splitSqliteList(row.versions)
      })),
      documentKinds: {
        topic: this.countDocumentKind("topic"),
        reference: this.countDocumentKind("reference"),
        index: this.countDocumentKind("index"),
        landing: this.countDocumentKind("landing"),
        stub: stubCount
      },
      sparseCategories: categoryCounts
        .filter(([, count]) => count < sparseThreshold)
        .map(([category, count]) => ({ category, count })),
      qualityPolicy,
      benchmarkHints: ["Run eval:question-bank against ibmi_docs_assist to validate end-to-end neural retrieval."],
      recommendations: ["Improvements should come from corpus, embeddings, fine-tuning, or evaluation; not manual rules."]
    };
  }

  recipes(): DocsRecipe[] {
    return RECIPES;
  }

  traceReport(limit = 50): TraceReport {
    return buildTraceReport(defaultTraceFile(), limit);
  }

  private getNeuralCandidates(): NeuralCandidate[] {
    const dbPath = path.join(this.packDir, "ibmi-docs.sqlite");
    const manifestPath = path.join(this.packDir, "manifest.json");
    const stat = fs.statSync(dbPath, { bigint: true });
    const manifestStat = fs.statSync(manifestPath, { bigint: true });
    const databaseGeneration = this.getMetaValue("generated_at") ?? "unknown-generation";
    // ctime/inode detect atomic replacements even when size and mtime were preserved.
    // Manifest and SQLite generation tie cache to pack logical identity, not just path.
    const fingerprint = [
      stat.dev,
      stat.ino,
      stat.size,
      stat.mtimeNs,
      stat.ctimeNs,
      manifestStat.size,
      manifestStat.mtimeNs,
      manifestStat.ctimeNs,
      databaseGeneration
    ].join(":");
    const cached = CorpusRepository.candidateCache.get(dbPath);
    if (cached?.fingerprint === fingerprint) return cached.candidates;
    const rows = this.db.prepare(`
      SELECT c.id AS chunk_id, c.chunk_index, d.id, d.title, d.source_kind, d.source_id, d.version, d.category, d.canonical_url,
             d.text_length, d.breadcrumbs_json, d.document_kind, d.canonical_topic_key,
             d.normalized_text_path, d.sha256, d.language, d.product,
             c.body, v.vector, dv.vector AS title_vector
      FROM chunks c
      JOIN documents d ON d.id = c.document_id
      JOIN chunk_vectors v ON v.chunk_id = c.id
      JOIN document_vectors dv ON dv.document_id = d.id
    `).all() as Row[];
    const candidates = rows.map((row) => ({
      chunkId: String(row.chunk_id),
      chunkIndex: Number(row.chunk_index),
      row,
      documentId: String(row.id),
      title: String(row.title),
      body: String(row.body ?? ""),
      category: String(row.category),
      version: String(row.version),
      breadcrumbs: parseStringArray(row.breadcrumbs_json),
      vector: bufferToNeuralVector(row.vector as Buffer),
      titleVector: bufferToNeuralVector(row.title_vector as Buffer)
    }));
    CorpusRepository.candidateCache.set(dbPath, { fingerprint, candidates, loadedAt: Date.now() });
    // MCP process normally uses one pack; limit avoids retaining hundreds of MB if an
    // operator inspects multiple packs in one session.
    while (CorpusRepository.candidateCache.size > 3) {
      const oldest = [...CorpusRepository.candidateCache.entries()]
        .sort((left, right) => left[1].loadedAt - right[1].loadedAt)[0];
      if (!oldest) break;
      CorpusRepository.candidateCache.delete(oldest[0]);
    }
    return candidates;
  }

  private hitFromAggregate(aggregate: NeuralDocumentAggregate, query: string): SearchHit {
    const row = aggregate.row;
    const best = aggregate.best;
    const primary = aggregate.primaryBest;
    const perspectiveScores = [...aggregate.perspectiveBest.values()]
      .map((passage) => passage.similarity)
      .sort((left, right) => left - right);
    const medianPerspectiveScore = perspectiveScores.length
      ? perspectiveScores[Math.floor(perspectiveScores.length / 2)]
      : primary.similarity;
    // Original query governs ranking. Neural reformulations only corroborate; they
    // cannot alone turn an unrelated topic into a high-confidence result.
    const score = roundScore(((primary.similarity * 0.72) + (medianPerspectiveScore * 0.18) + (best.similarity * 0.10)) * 100);
    const orderedPassages = [primary, ...aggregate.passages.filter((passage) => passage.candidate.chunkId !== primary.candidate.chunkId)];
    const passageSummary = orderedPassages
      .slice(0, 4)
      .map((passage, index) => `${index + 1}) ${makeSnippet(passage.candidate.body, "", 260)}`)
      .join(" ");
    return {
      id: aggregate.documentId,
      title: aggregate.title,
      snippet: makeSnippet([makeSnippet(primary.candidate.body, "", 520), passageSummary].filter(Boolean).join(" "), query, 700),
      score,
      semanticScore: roundScore(primary.similarity),
      sourceKind: String(row.source_kind) as SourceKind,
      sourceId: String(row.source_id),
      version: aggregate.version,
      category: aggregate.category,
      canonicalUrl: String(row.canonical_url),
      breadcrumbs: aggregate.breadcrumbs,
      textLength: Number(row.text_length ?? 0),
      documentKind: normalizeDocumentKind(row.document_kind),
      canonicalTopicKey: String(row.canonical_topic_key ?? ""),
      matchReasons: [
        `original query Transformers.js=${roundScore(primary.similarity)}`,
        `best neural perspective=${roundScore(best.similarity)}`,
        `corroborated neural perspectives=${aggregate.perspectiveBest.size}`
      ],
      relevanceWarnings: []
    };
  }

  private hitFromDocumentRow(row: Row, query: string, score: number): SearchHit {
    const content = this.readNormalizedText(row);
    return {
      id: String(row.id),
      title: String(row.title),
      snippet: makeSnippet(content, query, 520),
      score,
      sourceKind: String(row.source_kind) as SourceKind,
      sourceId: String(row.source_id),
      version: String(row.version),
      category: String(row.category),
      canonicalUrl: String(row.canonical_url),
      breadcrumbs: parseStringArray(row.breadcrumbs_json),
      textLength: Number(row.text_length ?? content.length),
      documentKind: normalizeDocumentKind(row.document_kind),
      canonicalTopicKey: String(row.canonical_topic_key ?? "")
    };
  }

  private materializeHit(hit: SearchHit, options: SearchOptions): SearchHit {
    if (!options.autoRead && !options.includeSections) return hit;
    const read = this.read(hit.id);
    if (!read) return hit;
    if (options.includeSections) hit.sectionsPreview = read.sections?.slice(0, 6);
    if (options.autoRead) {
      hit.autoReadApplied = true;
      hit.fullContent = read.content;
    }
    return hit;
  }

  private readNormalizedText(row: Row): string {
    const relativePath = String(row.normalized_text_path ?? "");
    const fullPath = resolveContainedExistingPath(this.packDir, relativePath);
    return fs.readFileSync(fullPath, "utf8");
  }

  private sectionsForDocument(documentId: string, content: string): TopicSection[] {
    const rows = this.db.prepare(`
      SELECT kind,title,body,start_line,end_line
      FROM document_sections
      WHERE document_id = ?
      ORDER BY section_index
    `).all(documentId) as Row[];
    if (rows.length) {
      return rows.map((row) => ({
        kind: normalizeSectionKind(row.kind),
        title: String(row.title),
        content: String(row.body),
        startLine: Number(row.start_line),
        endLine: Number(row.end_line)
      }));
    }
    return content.trim()
      ? [{ kind: "generic", title: "Content", content: content.slice(0, 4000), startLine: 1, endLine: content.split("\n").length }]
      : [];
  }

  private assertNeuralDataPackReady(): void {
    const provider = this.getMetaValue("embedding_provider");
    const model = this.getMetaValue("embedding_model");
    if (provider !== "transformers-js" || !model) throw new Error("The data pack does not contain Transformers.js embeddings. Rebuild the corpus with npm run build:pack.");
    const marker = embeddingModelDiagnostics();
    if (!marker.markerExists) throw new Error(`The local semantic model is not installed in ${marker.cacheDir}. Run npm install or node postinstall.cjs.`);
    if (marker.marker?.modelId !== model) {
      throw new Error(`The corpus requires ${model}, but the local installation reports ${marker.marker?.modelId ?? "an unknown model"}. Run npm install to sync them.`);
    }
    if (!fs.existsSync(path.join(marker.modelPath, "onnx", "model_quantized.onnx"))) {
      throw new Error(`The local semantic model is incomplete at ${marker.modelPath}. Run npm install to rebuild it.`);
    }
    // Verify required query->corpus head. Never silently degrades to another strategy
    // if the artifact is missing or corrupt.
    queryHeadDiagnostics();
  }

  private vectorCoverageDiagnostics(): VectorCoverageDiagnostics {
    const documents = this.scalarNumber("SELECT COUNT(*) FROM documents");
    const chunks = this.scalarNumber("SELECT COUNT(*) FROM chunks");
    const vectors = this.scalarNumber("SELECT COUNT(*) FROM chunk_vectors");
    const documentVectors = this.scalarNumber("SELECT COUNT(*) FROM document_vectors");
    const documentsWithoutChunks = this.scalarNumber(`
      SELECT COUNT(*)
      FROM documents d
      WHERE NOT EXISTS (
        SELECT 1
        FROM chunks c
        WHERE c.document_id = d.id
      )
    `);
    const chunksWithoutVectors = this.scalarNumber(`
      SELECT COUNT(*)
      FROM chunks c
      WHERE NOT EXISTS (
        SELECT 1
        FROM chunk_vectors v
        WHERE v.chunk_id = c.id
      )
    `);
    const documentsWithoutVectors = this.scalarNumber(`
      SELECT COUNT(*)
      FROM documents d
      WHERE NOT EXISTS (
        SELECT 1
        FROM document_vectors v
        WHERE v.document_id = d.id
      )
    `);
    return {
      ok: documents > 0 && chunks > 0 && vectors === chunks && documentVectors === documents
        && documentsWithoutChunks === 0 && chunksWithoutVectors === 0 && documentsWithoutVectors === 0,
      documents,
      chunks,
      vectors,
      documentVectors,
      documentsWithoutChunks,
      documentsWithoutVectors,
      chunksWithoutVectors
    };
  }

  private scalarNumber(sql: string): number {
    const row = this.db.prepare(sql).get() as Record<string, number> | undefined;
    return Number(row ? Object.values(row)[0] : 0);
  }

  private getMetaValue(key: string): string | undefined {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value;
  }

  private distinctValues(table: string, column: string): string[] {
    const rows = this.db.prepare(`SELECT DISTINCT ${column} AS value FROM ${table} ORDER BY value`).all() as Array<{ value: string }>;
    return rows.map((row) => String(row.value));
  }

  private countBy(column: string): Record<string, number> {
    const rows = this.db.prepare(`SELECT ${column} AS value, COUNT(*) AS count FROM documents GROUP BY ${column} ORDER BY ${column}`).all() as Array<{ value: string; count: number }>;
    return Object.fromEntries(rows.map((row) => [String(row.value), Number(row.count)]));
  }

  private countDocumentKind(kind: string): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS count FROM documents WHERE document_kind = ?").get(kind) as { count: number }).count);
  }

  private recordTrace(tool: string, started: number, event: Partial<TraceInputEvent>): void {
    if (!isTraceEnabled()) return;
    appendTraceEvent(defaultTraceFile(), { timestamp: new Date().toISOString(), tool, durationMs: Date.now() - started, ...event });
  }
}

function augmentQuestionForResponseLocale(question: string, responseLocale?: "en" | "de"): string {
  if (responseLocale !== "de") return question;
  return `${question}\n\nRespond in German. Keep IBM i command names, message IDs, and quoted documentation titles in English.`;
}

function normalizeVersionOption(value?: string): string | undefined {
  const text = String(value ?? "").trim();
  if (!text) return undefined;
  return text.startsWith("IBM i ") ? text.slice(6).trim() : text;
}

function composeNeuralQuestion(question: string, language?: string, code?: string): string {
  return [
    question.trim(),
    language ? `Language or environment hint: ${language.trim()}` : "",
    code ? `Code context:\n${code.trim()}` : ""
  ].filter((part) => part.trim()).join("\n\n").trim();
}

function buildAssistQueryPerspectives(question: string, language?: string, code?: string): string[] {
  const primary = composeNeuralQuestion(question, undefined, code);
  const contextual = composeNeuralQuestion(question, language, code);
  return uniqueNonEmpty([
    primary,
    contextual === primary ? "" : contextual,
    ...buildNeuralQueryPerspectives(question),
    code?.trim() ?? ""
  ]).slice(0, 4);
}

function composeNeuralRerankerQuestion(question: string, code?: string): string {
  return [
    question.trim(),
    code ? `Code context:\n${code.trim()}` : ""
  ].filter((part) => part.trim()).join("\n\n").trim();
}

function splitSqliteList(value: unknown): string[] {
  return [...new Set(String(value ?? "").split(",").map((item) => item.trim()).filter(Boolean))];
}

function insertNeuralPassageMatch(passages: NeuralPassageMatch[], match: NeuralPassageMatch, maxItems: number): void {
  passages.push(match);
  passages.sort((a, b) => b.similarity - a.similarity);
  if (passages.length > maxItems) passages.splice(maxItems);
}

function neuralFacetSimilarity(queryVector: Float32Array, candidate: NeuralCandidate): number {
  const contentSimilarity = neuralCosineSimilarity(queryVector, candidate.vector);
  if (candidate.chunkIndex !== 0) return contentSimilarity;
  return Math.max(contentSimilarity, neuralCosineSimilarity(queryVector, candidate.titleVector));
}

function numericDistribution(values: number[]): { mean: number; standardDeviation: number } {
  if (!values.length) return { mean: 0, standardDeviation: 1 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, standardDeviation: Math.sqrt(variance) || 1 };
}

function zScore(value: number, distribution: { mean: number; standardDeviation: number }): number {
  return (value - distribution.mean) / distribution.standardDeviation;
}

function buildNeuralCoverage(input: {
  evidence: SearchHit[];
  reads: ContextReadSummary[];
  sections: Array<{ id: string; title: string; sections: TopicSection[] }>;
  warnings: string[];
  directEmbeddingScore: number;
  rerankerLogit: number;
  supported: boolean;
}): AssistCoverage {
  const sectionCount = input.sections.reduce((total, topic) => total + topic.sections.length, 0);
  const status: AssistCoverage["status"] = !input.supported
    ? "thin"
    : input.evidence.length >= 2 && input.reads.length
      ? "complete"
      : "partial";
  return {
    status,
    summary: `${input.evidence.length} evidence item(s), ${input.reads.length} read(s), ${sectionCount} section(s); embedding=${roundScore(input.directEmbeddingScore)}; reranker=${roundScore(input.rerankerLogit)}.`,
    evidenceCount: input.evidence.length,
    readCount: input.reads.length,
    sectionCount,
    matchedTechnicalTerms: [],
    missingTechnicalTerms: [],
    warnings: input.warnings
  };
}

function toReadSummary(read: ReadResult, query: string, sectionLimit: number, retrievedSnippet = ""): ContextReadSummary {
  const excerpt = joinUniqueFragments([
    retrievedSnippet,
    makeSnippet(read.content, query, 900)
  ], 1200);
  return {
    id: read.id,
    title: read.title,
    version: read.version,
    category: read.category,
    sourceKind: read.sourceKind,
    canonicalUrl: read.canonicalUrl,
    documentKind: read.documentKind,
    canonicalTopicKey: read.canonicalTopicKey,
    textLength: read.textLength,
    excerpt,
    focusedSections: (read.sections ?? []).slice(0, sectionLimit)
  };
}

function readToCitation(read: ReadResult, section?: string): AnswerCitation {
  return { id: read.id, title: read.title, version: read.version, sourceKind: read.sourceKind, canonicalUrl: read.canonicalUrl, section };
}

function uniqueCandidatesByChunk<T extends { candidate: NeuralCandidate }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.candidate.chunkId)) return false;
    seen.add(item.candidate.chunkId);
    return true;
  });
}

function uniqueCandidatesByDocument<T extends { candidate: NeuralCandidate }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.candidate.documentId)) return false;
    seen.add(item.candidate.documentId);
    return true;
  });
}

function uniqueCandidatesByCanonicalTopic<T extends { candidate: NeuralCandidate }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    // Canonical key groups the same documentation published for multiple releases;
    // if missing, the document remains its own identity.
    const canonicalTopic = String(item.candidate.row.canonical_topic_key ?? "").trim();
    const identity = canonicalTopic || item.candidate.documentId;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

function selectResponseCandidates(candidates: NeuralAnswerCandidate[], maxDocuments = 3): NeuralAnswerCandidate[] {
  if (!candidates.length) return [];
  const top = candidates[0];
  const topLength = compactAnswerPassage(top.body, 900).length;
  const sameDocument = candidates.slice(1, 12).filter((candidate) =>
    candidate.candidate.documentId === top.candidate.documentId
    && candidate.relevanceLogit >= Math.max(MIN_NEURAL_PASSAGE_LOGIT, top.relevanceLogit - 2.5)
  );
  const expandedPrimary = topLength < 120
    ? sameDocument
      .filter((candidate) => compactAnswerPassage(candidate.body, 900).length > topLength + 80)
      .sort((left, right) => {
        const leftLength = Math.min(900, compactAnswerPassage(left.body, 900).length) / 900;
        const rightLength = Math.min(900, compactAnswerPassage(right.body, 900).length) / 900;
        return (right.relevanceLogit + rightLength * 0.8) - (left.relevanceLogit + leftLength * 0.8);
      })[0]
    : undefined;
  const selectedTop = expandedPrimary ?? top;
  const documentLead = candidates.find((candidate) =>
    candidate.candidate.documentId === selectedTop.candidate.documentId
    && candidate.candidate.chunkIndex === 0
    && !candidate.id.includes("::semantic-span:")
  );
  // Most relevant window adds precision; first block of same document adds definition
  // and context. Both neural evidences combine for a self-contained answer without copying other topics.
  const primary = documentLead && documentLead.id !== selectedTop.id
    ? {
        ...selectedTop,
        body: combineDocumentEvidence(
          compactAnswerPassage(documentLead.body, 1_150),
          compactAnswerPassage(selectedTop.body, 450)
        )
      }
    : selectedTop;
  const selected = [primary];
  const primaryTopicKey = String(primary.candidate.row.canonical_topic_key ?? "");
  const seenTopics = new Set(primaryTopicKey ? [primaryTopicKey] : []);
  const relativeFloor = Math.max(MIN_NEURAL_PASSAGE_LOGIT, top.relevanceLogit - 0.9);
  const basePerspectiveCount = Math.max(1, primary.basePerspectiveCount);
  const perspectiveStats = Array.from({ length: basePerspectiveCount }, (_, perspectiveIndex) => {
    const values = candidates
      .map((candidate) => candidate.perspectiveRerankerLogits[perspectiveIndex])
      .filter(Number.isFinite)
      .sort((left, right) => right - left);
    if (!values.length) return { median: 0, spread: 1, discriminativeWeight: 0 };
    const median = values[Math.floor(values.length / 2)];
    const top = values[0];
    const spread = Math.sqrt(
      values.reduce((sum, value) => sum + (value - median) ** 2, 0) / values.length
    ) || 1;
    // A generic view often assigns high, nearly flat logits to many documents. Top-median
    // margin measures how much discriminative information that perspective really adds,
    // without looking at its text or category.
    const discriminativeWeight = 1 - Math.exp(-Math.max(0, top - median));
    return { median, spread, discriminativeWeight };
  });
  const normalizedPerspectiveCoverage = (candidate: NeuralAnswerCandidate): number[] =>
    perspectiveStats.map((stats, perspectiveIndex) => {
      const logit = candidate.perspectiveRerankerLogits[perspectiveIndex];
      if (!Number.isFinite(logit) || stats.discriminativeWeight <= 0) return 0;
      return sigmoidScore((logit - stats.median) / stats.spread) * stats.discriminativeWeight;
    });
  const coveredPerspectives = normalizedPerspectiveCoverage(primary);
  const finiteTitleLogits = candidates
    .map((candidate) => candidate.titleRelevanceLogit)
    .filter(Number.isFinite);
  const maximumTitleLogit = finiteTitleLogits.length
    ? Math.max(...finiteTitleLogits)
    : Number.NEGATIVE_INFINITY;
  const normalizedTitleAlignment = (candidate: NeuralAnswerCandidate): number =>
    Number.isFinite(candidate.titleRelevanceLogit) && Number.isFinite(maximumTitleLogit)
      ? Math.exp(Math.min(0, candidate.titleRelevanceLogit - maximumTitleLogit))
      : 0;

  // Answer may require several evidences. MMR applies over neural outputs: content
  // cross-encoder relevance, document-identity cross-encoder alignment, perspective
  // consensus, and vector diversity. No words or categories are inspected.
  const alternatives = candidates
    .filter((candidate) => candidate.id !== primary.id)
    // Only documents within the same query->corpus neighborhood can complement the answer.
    // Ratio operates on neural outputs and prevents MMR diversity from introducing remote topics as filler.
    .filter((candidate) => candidate.directSimilarity >= primary.directSimilarity * 0.65)
    .filter((candidate) => candidate.relevanceLogit >= relativeFloor
      || Math.max(...normalizedPerspectiveCoverage(candidate), 0) >= 0.35
      || normalizedTitleAlignment(candidate) >= 0.7)
    .filter((candidate) => compactAnswerPassage(candidate.body, 900).length >= 20);
  // Two documents cover most answers. A third is allowed only when its logit is nearly
  // tied with the primary; this stabilizes composite coverage against small numeric
  // differences between ONNX backends without turning diversity into tangential filler.
  while (selected.length < maxDocuments && alternatives.length) {
    let bestIndex = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < alternatives.length; index += 1) {
      const candidate = alternatives[index];
      if (selected.length >= 2 && candidate.relevanceLogit < top.relevanceLogit - 0.15) continue;
      const topicKey = String(candidate.candidate.row.canonical_topic_key ?? "");
      if (topicKey && seenTopics.has(topicKey)) continue;
      const maximumRedundancy = Math.max(...selected.map((item) =>
        neuralCosineSimilarity(candidate.candidate.vector, item.candidate.vector)
      ));
      if (maximumRedundancy >= 0.985) continue;
      const candidateCoverage = normalizedPerspectiveCoverage(candidate);
      const relevance = Math.exp(Math.min(0, candidate.relevanceLogit - top.relevanceLogit));
      const novelty = 1 - Math.max(-1, Math.min(1, maximumRedundancy));
      const coverageGain = candidateCoverage.reduce((gain, value, perspectiveIndex) =>
        gain + Math.max(0, value - coveredPerspectives[perspectiveIndex]), 0
      ) / basePerspectiveCount;
      const directAlignment = primary.directSimilarity > 0
        ? Math.max(0, Math.min(1, candidate.directSimilarity / primary.directSimilarity))
        : 0;
      const titleAlignment = normalizedTitleAlignment(candidate);
      const score = (relevance * 0.50)
        + (titleAlignment * 0.20)
        + (novelty * 0.08)
        + (coverageGain * 0.12)
        + (directAlignment * 0.10);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) break;
    const [chosen] = alternatives.splice(bestIndex, 1);
    selected.push(chosen);
    const chosenCoverage = normalizedPerspectiveCoverage(chosen);
    chosenCoverage.forEach((value, perspectiveIndex) => {
      coveredPerspectives[perspectiveIndex] = Math.max(coveredPerspectives[perspectiveIndex], value);
    });
    const topicKey = String(chosen.candidate.row.canonical_topic_key ?? "");
    if (topicKey) seenTopics.add(topicKey);
  }
  return selected;
}

function sigmoidScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return 1 / (1 + Math.exp(-value));
}

/**
 * Preserves full intent. Splitting a technical request by position altered words and
 * relations; the neural head generates semantic projection without cuts or hand-built views.
 */
function buildNeuralQueryPerspectives(query: string): string[] {
  const clean = query.trim();
  if (!clean) return [];
  const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const sentences = [...segmenter.segment(clean)]
    .map((segment) => segment.segment.replace(/\s+/g, " ").trim())
    .filter((sentence) => sentence.length >= 24 && sentence.length < clean.length);
  // Perspectives preserve complete linguistic units. They do not extract keywords,
  // commands, or categories via regex or manual dictionaries.
  return uniqueNonEmpty([clean, ...sentences]).slice(0, 4);
}

/**
 * Builds structural windows so the cross-encoder reads internal conditions without
 * relying on fixed data pack cuts. Intl.Segmenter provides linguistic boundaries and
 * each sentence then participates by neural relevance.
 */
function buildNeuralPassageWindows(text: string): string[] {
  const clean = normalizeCorpusPassage(text, false);
  if (!clean) return [];
  const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const sentences = [...segmenter.segment(clean)]
    .map((segment) => segment.segment.replace(/\s+/g, " ").trim())
    .filter((sentence) => sentence.length >= 20);
  if (!sentences.length) return [clean.slice(0, 700)];
  const windows: string[] = [];
  for (let index = 0; index < sentences.length; index += 2) {
    const window = [sentences[index], sentences[index + 1]]
      .filter(Boolean)
      .join(" ")
      .slice(0, 700)
      .trim();
    if (window) windows.push(window);
  }
  return uniqueNonEmpty(windows).slice(0, 8);
}

function renderFinalAgentAnswer(input: {
  supported: boolean;
  candidates: NeuralAnswerCandidate[];
  requestedVersion?: string;
}): string {
  if (!input.supported || !input.candidates.length) {
    return "No sufficiently related documentary evidence was found in the IBM i corpus to answer reliably.";
  }
  const fragments = input.candidates
    .map((candidate) => ({
      title: candidate.title.trim(),
      // A passage up to 1,600 characters keeps parameters, conditions, and
      // restrictions that could previously be cut mid-answer.
      body: compactAnswerPassage(candidate.body, 1600)
    }))
    .filter((fragment) => Boolean(fragment.body));
  if (!fragments.length) {
    return "No sufficiently related documentary evidence was found in the IBM i corpus to answer reliably.";
  }
  const rendered = fragments.map((fragment) => renderTitledAnswerFragment(fragment.title, fragment.body));
  const answer = rendered.length === 1
    ? rendered[0]
    : [rendered[0], "", ...rendered.slice(1).map((fragment) => `- ${fragment}`)].join("\n");
  const primaryVersion = input.candidates[0].version;
  if (input.requestedVersion && primaryVersion && primaryVersion !== input.requestedVersion) {
    return `${answer}\n\nThe available information corresponds to IBM i ${primaryVersion}; no equivalently relevant support was found in IBM i ${input.requestedVersion}.`;
  }
  return answer;
}

function renderTitledAnswerFragment(title: string, body: string): string {
  if (!title) return body;
  // Title is useful evidence (e.g. command name), not internal telemetry. Avoid
  // repeating it when the passage already starts with it.
  if (body.toLocaleLowerCase().startsWith(title.toLocaleLowerCase())) return body;
  return `${title}: ${body}`;
}

function normalizeCorpusPassage(text: string, stripPresentationMetadata = true): string {
  const paragraphs = String(text ?? "")
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .filter((paragraph) => !(paragraph.includes("IBM i programming resources >") && paragraph.split(">").length >= 3))
    .filter((paragraph) => !stripPresentationMetadata || !(paragraph.includes("Last Updated:") && paragraph.length <= 240))
    .filter((paragraph) => !stripPresentationMetadata || !paragraph.toLocaleLowerCase().startsWith("parent topic:"));
  return uniqueReadableItems(paragraphs).join(" ").trim();
}

function compactAnswerPassage(text: string, maxLength: number): string {
  const normalized = normalizeCorpusPassage(text);
  if (!normalized) return "";
  const numberedFragments = normalized
    .split(/\s+\d+\)\s+/)
    .map((fragment) => fragment.trim())
    .filter(Boolean);
  const uniqueFragments = uniqueReadableItems(numberedFragments);
  let compact = uniqueFragments.join(" ");
  const words = compact.split(/\s+/).filter(Boolean);
  if (words.length === 2 && words[0].toLocaleLowerCase() === words[1].toLocaleLowerCase()) {
    compact = words[0];
  }
  if (compact.length > maxLength) {
    const clipped = compact.slice(0, maxLength);
    const sentenceEnd = Math.max(clipped.lastIndexOf(". "), clipped.lastIndexOf("; "), clipped.lastIndexOf(": "));
    compact = `${(sentenceEnd >= Math.floor(maxLength * 0.55) ? clipped.slice(0, sentenceEnd + 1) : clipped).trim()}…`;
  }
  return compact;
}

function makeSnippet(text: string, _query: string, maxLength: number): string {
  const clean = text.split("\r").join(" ").split("\n").join(" ").split("\t").join(" ").trim();
  if (!clean) return "";
  // Window was already chosen by embeddings/cross-encoder. Presentation does not
  // relocate text via exact matches.
  const snippet = clean.slice(0, maxLength).trim();
  return snippet.length < clean.length ? `${snippet}…` : snippet;
}

function joinUniqueFragments(fragments: string[], maxLength: number): string {
  const joined = uniqueReadableItems(fragments).join(" ");
  return joined.length > maxLength ? `${joined.slice(0, maxLength).trim()}…` : joined;
}

function combineDocumentEvidence(lead: string, detail: string): string {
  if (!detail || lead.toLocaleLowerCase().includes(detail.toLocaleLowerCase())) return lead;
  return joinUniqueFragments([lead, detail], 1_600);
}

function uniqueReadableItems(items: string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const item of items) {
    const clean = item.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(clean);
  }
  return output;
}

function parseStringArray(value: unknown): string[] {
  try {
    const parsed = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function normalizeDocumentKind(value: unknown): SearchHit["documentKind"] {
  const text = String(value ?? "topic");
  if (text === "reference" || text === "index" || text === "landing" || text === "stub") return text;
  return "topic";
}

function normalizeSectionKind(value: unknown): TopicSection["kind"] {
  const text = String(value ?? "generic");
  const allowed: TopicSection["kind"][] = ["syntax", "parameters", "description", "examples", "notes", "restrictions", "messages", "recovery", "related", "generic"];
  return allowed.includes(text as TopicSection["kind"]) ? text as TopicSection["kind"] : "generic";
}

function roundScore(value: number): number {
  return Math.round(value * 100000) / 100000;
}

function uniqueNonEmpty<T extends string>(values: T[]): T[] {
  const seen = new Set<string>();
  const output: T[] = [];
  for (const value of values) {
    const text = String(value ?? "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    output.push(text as T);
  }
  return output;
}
