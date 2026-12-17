// oxlint-disable effecttsgo/node-builtin-import -- starts the plain-Node helper as a child process and talks raw HTTP to it
import * as NodeChildProcess from "node:child_process";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodePath from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const HELPER = NodePath.join(import.meta.dirname, "mocha-jev-route.mjs");

let helper: NodeChildProcess.ChildProcess;
let fakeApi: NodeHttp.Server;
let port = 0;
const upstreamBodies: Array<Record<string, unknown>> = [];

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = NodeHttp.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port: free } = probe.address() as NodeNet.AddressInfo;
      probe.close(() => resolve(free));
    });
  });
}

function request(options: {
  readonly method: string;
  readonly path?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}): Promise<{ readonly status: number; readonly headers: NodeHttp.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = NodeHttp.request(
      {
        host: "127.0.0.1",
        port,
        method: options.method,
        path: options.path ?? "/route",
        headers: { Host: `127.0.0.1:${port}`, ...options.headers },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

const routeBody = JSON.stringify({
  prompt: "who are the best guards",
  threads: [
    { id: "t:1%", title: "Best NBA defenders" },
    { id: "t-2", title: "Mixing vocals" },
  ],
});
const json = { "Content-Type": "application/json" };

beforeAll(async () => {
  fakeApi = NodeHttp.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      upstreamBodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.writeHead(200, json).end(
        JSON.stringify({
          model: "jev-1.16.0",
          answers: {
            route: { type: "choice", choice: "thread_1", probabilities: { thread_1: 0.9 } },
          },
          usage: { input_tokens: 10 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => fakeApi.listen(0, "127.0.0.1", resolve));
  const apiPort = (fakeApi.address() as NodeNet.AddressInfo).port;
  port = await freePort();
  helper = NodeChildProcess.spawn(process.execPath, [HELPER, "--port", String(port)], {
    env: {
      ...process.env,
      TYPESAFE_API_KEY: "FAKE",
      MOCHA_JEV_API_URL: `http://127.0.0.1:${apiPort}/v1/systemone`,
      MOCHA_JEV_USAGE_LOG: "",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    helper.once("exit", (code) => reject(new Error(`helper exited with ${code}`)));
    helper.stderr?.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("mocha-jev-route:")) resolve();
    });
  });
});

afterAll(async () => {
  helper?.kill();
  await new Promise<void>((resolve) => fakeApi?.close(() => resolve()));
});

describe("mocha-jev-route helper", () => {
  it("treats a missing Origin on /route as the desktop app", async () => {
    const preflight = await request({ method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe("t3code://app");

    const post = await request({ method: "POST", headers: json, body: routeBody });
    expect(post.status).toBe(200);
    expect(post.headers["access-control-allow-origin"]).toBe("t3code://app");
  });

  it("forwards only the draft and titles, and accepts ids with : and %", async () => {
    const sent = upstreamBodies.at(-1) as {
      state: unknown;
      questions: { route: { criteria: Record<string, string> } };
    };
    expect(sent.state).toEqual({ new_message: "who are the best guards" });
    expect(sent.questions.route.criteria.thread_1).toBe(
      'The conversation titled "Best NBA defenders".',
    );
  });

  it("refuses a null or unknown Origin", async () => {
    for (const origin of ["null", "https://evil.example"]) {
      expect((await request({ method: "OPTIONS", headers: { Origin: origin } })).status).toBe(403);
      const post = await request({
        method: "POST",
        headers: { ...json, Origin: origin },
        body: routeBody,
      });
      expect(post.status).toBe(403);
    }
  });

  it("refuses a missing Origin off /route or on another method", async () => {
    expect((await request({ method: "GET" })).status).toBe(403);
    expect((await request({ method: "POST", path: "/other", headers: json })).status).toBe(403);
  });

  it("survives a malformed path", async () => {
    const odd = await request({
      method: "POST",
      path: "//",
      headers: { ...json, Origin: "t3code://app" },
      body: routeBody,
    });
    expect(odd.status).toBe(404);
    expect(helper.exitCode).toBeNull();
    expect((await request({ method: "POST", headers: json, body: routeBody })).status).toBe(200);
  });

  it("refuses a rebinding Host", async () => {
    const rebound = await request({
      method: "POST",
      headers: { ...json, Host: `evil.example:${port}`, Origin: "t3code://app" },
      body: routeBody,
    });
    expect(rebound.status).toBe(421);
  });
});
