import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  configuredEmbeddingModel,
  configuredEmbeddingModelIdentity,
  cosineSimilarity,
  embedTexts,
  semanticPassageText,
  semanticQueryText
} from "../src/repository/neuralEmbeddings.js";

describe("fine-tuned E5 Transformer for IBM i", () => {
  it("resolves only the fine-tuned ONNX model included in the project", () => {
    const modelPath = configuredEmbeddingModel();
    expect(configuredEmbeddingModelIdentity()).toBe("ibmi-docs/multilingual-e5-base-ibmi-v1");
    expect(fs.existsSync(path.join(modelPath, "onnx", "model_quantized.onnx"))).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(path.join(modelPath, "model-manifest.json"), "utf8")) as {
      kind: string;
      dtype: string;
      training: { tunedBlindTestMrrAt10: number; baseBlindTestMrrAt10: number };
    };
    expect(manifest.kind).toBe("full-transformer-bi-encoder-finetune");
    expect(manifest.dtype).toBe("q8");
    expect(manifest.training.tunedBlindTestMrrAt10).toBeGreaterThan(manifest.training.baseBlindTestMrrAt10);
  });

  it("retrieves by meaning and keeps 768 dimensions", async () => {
    const vectors = await embedTexts([
      semanticQueryText("How do I compile an RPGLE module specifying the source file?"),
      semanticPassageText({ body: "CRTRPGMOD creates an ILE RPG module and SRCFILE identifies the source file." }),
      semanticPassageText({ body: "WRKACTJOB shows active jobs on the system." })
    ], { localOnly: true });
    expect(vectors).toHaveLength(3);
    expect(vectors.every((vector) => vector.length === 768)).toBe(true);
    expect(cosineSimilarity(vectors[0], vectors[1])).toBeGreaterThan(
      cosineSimilarity(vectors[0], vectors[2]) + 0.15
    );
  }, 30_000);
});
