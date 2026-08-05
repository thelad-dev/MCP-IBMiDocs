import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["dist/**", "node_modules/**"],
    // End-to-end tests load local embeddings and reranker, and some validate
    // several consecutive CLI/MCP processes. On CPU they can exceed one minute
    // without indicating a real hang.
    testTimeout: 180000,
    // Each worker can load E5 and BGE in memory. Serializing files avoids
    // false failures from RAM pressure when CLI and MCP suites overlap.
    fileParallelism: false,
    maxWorkers: 1
  }
});
