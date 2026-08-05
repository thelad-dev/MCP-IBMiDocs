import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { downloadFileWithTimeout } from "../src/util/fetch.js";

const temporaryRoots: string[] = [];
const servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  await Promise.all(temporaryRoots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

async function serve(body: Buffer, declareLength = true): Promise<string> {
  const server = http.createServer((_request, response) => {
    response.statusCode = 200;
    response.setHeader("content-type", "application/gzip");
    if (declareLength) response.setHeader("content-length", body.length);
    response.end(body);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test HTTP port was not obtained.");
  return `http://127.0.0.1:${address.port}/pack.tgz`;
}

async function destination(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ibmi-docs-download-"));
  temporaryRoots.push(root);
  return path.join(root, "pack.tgz");
}

describe("streaming download", () => {
  it("materializes the file without buffering the full asset in memory", async () => {
    const body = Buffer.alloc(256 * 1024, 0x5a);
    const url = await serve(body);
    const file = await destination();

    const result = await downloadFileWithTimeout(url, file, { maxBytes: body.length + 1 });
    expect(result.bytes).toBe(body.length);
    expect(await fs.readFile(file)).toEqual(body);
  });

  it("truncates a chunked response that exceeds the limit and removes partial files", async () => {
    const body = Buffer.alloc(64 * 1024, 0x41);
    const url = await serve(body, false);
    const file = await destination();

    await expect(downloadFileWithTimeout(url, file, { maxBytes: 1024 })).rejects.toThrow(/exceeds the maximum|too large/i);
    const entries = await fs.readdir(path.dirname(file));
    expect(entries).toEqual([]);
  });

  it("rejects invalid limits before starting a download", async () => {
    const file = await destination();
    await expect(downloadFileWithTimeout("http://127.0.0.1:1/no-fetch", file, { maxBytes: Number.NaN }))
      .rejects.toThrow(/maxBytes must be/i);
  });

  it("aborts on timeout and removes the partial file", async () => {
    const server = http.createServer((_request, response) => {
      response.statusCode = 200;
      response.setHeader("content-type", "application/gzip");
      setTimeout(() => response.end(Buffer.alloc(1024)), 250);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test HTTP port was not obtained.");
    const file = await destination();

    await expect(downloadFileWithTimeout(`http://127.0.0.1:${address.port}/slow`, file, { timeoutMs: 20 }))
      .rejects.toThrow(/Timeout downloading/i);
    expect(await fs.readdir(path.dirname(file))).toEqual([]);
  });
});
