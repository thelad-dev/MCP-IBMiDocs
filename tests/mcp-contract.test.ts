import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { MAX_CODE_CHARS, MAX_QUESTION_CHARS } from "../src/util/inputLimits.js";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER_ENTRY = path.join(ROOT_DIR, "dist", "src", "server.js");
const PACK_DIR = path.join(ROOT_DIR, "data", "pack");

describe("public agent-first MCP contract", () => {
  let client: Client;

  beforeAll(async () => {
    // The test uses real stdio to validate exactly what an external agent
    // receives; it does not invoke private handlers or repository classes.
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [SERVER_ENTRY],
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        IBMI_DOCS_PACK_DIR: PACK_DIR,
        IBMI_DOCS_TOOL_PROFILE: "agent",
        NO_COLOR: "1"
      } as Record<string, string>,
      stderr: "pipe"
    });
    client = new Client({ name: "ibmi-docs-contract-test", version: "1" }, { capabilities: {} });
    await client.connect(transport);
  }, 120_000);

  afterAll(async () => {
    await client?.close();
  });

  it("exposes a single tool with a compact input schema", async () => {
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual(["ibmi_docs_assist"]);
    const schema = listed.tools[0].inputSchema as {
      properties?: Record<string, { maxLength?: number }>;
    };
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual(["code", "language", "question", "version"]);
    expect(schema.properties?.question?.maxLength).toBe(MAX_QUESTION_CHARS);
    expect(schema.properties?.code?.maxLength).toBe(MAX_CODE_CHARS);
  });

  it("does not publish resources or diagnostic prompts in the user profile", async () => {
    // Without announcing those capabilities, the protocol responds Method not found:
    // there is no decorative empty list the client might try to use.
    await expect(client.listResources()).rejects.toThrow(/Method not found/i);
    await expect(client.listPrompts()).rejects.toThrow(/Method not found/i);
  });

  it("returns a single final text without structuredContent or internal telemetry", async () => {
    const result = await client.callTool({
      name: "ibmi_docs_assist",
      arguments: { question: "What is the command used to invoke RLU?" }
    }, undefined, { timeout: 180_000 });

    expect(result.structuredContent).toBeUndefined();
    const content = (result as { content: unknown[] }).content;
    expect(content).toHaveLength(1);
    const block = content[0] as { type: string; text?: string };
    expect(block.type).toBe("text");
    expect(block.text).toMatch(/STRRLU|Start Report Layout Utility/i);
    expect(block.text).not.toMatch(/retrievalPlan|taskPlan|semanticScore|Structured summary|Score:|ID:/i);
  }, 180_000);

  it("declares lack of support instead of answering with tangential documentation", async () => {
    const result = await client.callTool({
      name: "ibmi_docs_assist",
      arguments: { question: "Evaluate whether an MCP tool should return JSON or only a final answer" }
    }, undefined, { timeout: 180_000 });
    const content = (result as { content: unknown[] }).content;
    const block = content[0] as { type: string; text?: string };

    expect(result.structuredContent).toBeUndefined();
    expect(block.text).toMatch(/No sufficiently related documentary evidence/i);
    expect(block.text).not.toMatch(/DDS8196|Workstation I\/O|SQL messages/i);
  }, 180_000);
});
