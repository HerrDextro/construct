/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it } from "node:test";

import { readAnswer, runLoop } from "./loop.ts";
import { type Account, NeedsKeyError } from "./models.ts";
import { builderTools, isOpenToRecipes } from "./tools.ts";
import { findDoubles, readRecipes } from "./recipe-list.ts";
import { findSigns } from "./recipes.ts";

const SCHEMA = { type: "object", properties: { reply: { type: "string" } }, required: ["reply"] };

void describe("runLoop", () => {
    let server: Server;
    let requests: { path: string; body: any; key?: string }[] = [];
    let answers: { status?: number; body: object }[] = [];

    before(async () => {
        server = createServer((request, response) => {
            let text = "";
            request.on("data", (chunk) => (text += chunk));
            request.on("end", () => {
                requests.push({ path: request.url!, body: JSON.parse(text), key: request.headers.authorization });
                const { status = 200, body } = answers.shift() ?? { status: 418, body: {} };
                response.writeHead(status, { "retry-after": "0.01" }).end(JSON.stringify(body));
            });
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    });
    after(() => server.close());
    beforeEach(() => {
        requests = [];
        answers = [];
    });

    const account = (api: Account["api"]): Account => ({
        api,
        provider: "test",
        name: "Test",
        model: "model-1",
        effort: "high",
        key: "secret",
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    });
    const echo = {
        name: "echo",
        description: "",
        parameters: {},
        step: () => "Echoing",
        run: async ({ say }: Record<string, unknown>) => `heard ${String(say)}`,
    };
    const run = (api: Account["api"]): ReturnType<typeof runLoop<{ reply: string }>> =>
        runLoop({
            account: account(api),
            system: "Be brief.",
            input: "Hi",
            schema: SCHEMA,
            tools: [echo],
            signal: new AbortController().signal,
            remember: false,
        });
    const chat = (message: object): { body: object } => ({ body: { choices: [{ message }] } });
    const chatCall = (name: string, input: string): object => ({
        content: null,
        extra_content: { signed: true },
        tool_calls: [{ id: "1", type: "function", function: { name, arguments: input } }],
    });

    void it("uses tools and gives the answer in the common format", async () => {
        answers = [chat(chatCall("echo", '{"say":"a"}')), chat(chatCall("give_answer", '{"reply":"done"}'))];
        assert.deepEqual((await run("chat")).output, { reply: "done" });
        assert.equal(requests[0].path, "/v1/chat/completions");
        assert.equal(requests[0].key, "Bearer secret");
        const [, , said, result] = requests[1].body.messages;
        assert.deepEqual(said.extra_content, { signed: true }, "what the model said goes back untouched");
        assert.deepEqual(result, { role: "tool", tool_call_id: "1", content: "heard a" });
    });

    void it("does the same in the format of OpenAI's newest models, without leaving anything stored there", async () => {
        const call = (name: string, input: string): object => ({
            type: "function_call",
            call_id: "1",
            name,
            arguments: input,
        });
        answers = [
            { body: { output: [{ type: "reasoning", encrypted_content: "x" }, call("echo", '{"say":"a"}')] } },
            { body: { output: [call("give_answer", '{"reply":"done"}')] } },
        ];
        assert.deepEqual((await run("responses")).output, { reply: "done" });
        assert.equal(requests[0].path, "/v1/responses");
        assert.equal(requests[0].body.store, false);
        assert.deepEqual(requests[0].body.reasoning, { effort: "high" });
        assert.deepEqual(
            requests[1].body.input.map((item: any) => item.type ?? item.role),
            ["user", "reasoning", "function_call", "function_call_output"],
        );
    });

    void it("copes with models without effort, busy services and answers in plain text", async () => {
        answers = [
            { status: 400, body: { error: { message: "Unsupported parameter: reasoning.effort" } } },
            { status: 429, body: { error: { message: "Slow down" } } },
            { body: { output: [{ type: "message", content: [{ type: "output_text", text: "Just text" }] }] } },
        ];
        assert.deepEqual((await run("responses")).output, { reply: "Just text" });
        assert.equal(requests[1].body.reasoning, undefined);
    });

    void it("asks for another key when this one is refused", async () => {
        answers = [{ status: 401, body: {} }];
        await assert.rejects(run("chat"), NeedsKeyError);
    });

    void it("says so when the credit is used up, instead of trying again", async () => {
        answers = [{ status: 429, body: { error: { message: "You exceeded your current quota" } } }];
        await assert.rejects(run("chat"), /exceeded your current quota/);
        assert.equal(requests.length, 1);
    });

    void it("reads an answer with something around it", () => {
        assert.deepEqual(readAnswer('Sure!\n```json\n{"reply":"x"}\n```', SCHEMA), { reply: "x" });
    });
});

void describe("builderTools", () => {
    const tool = (trust: "user" | "stranger", name: string): ((input: Record<string, unknown>) => Promise<string>) =>
        builderTools(trust).find((each) => each.name === name)!.run;

    void it("keeps everyone out of what lies outside", async () => {
        for (const path of [
            "../outside.txt",
            "C:/Windows/win.ini",
            ".git/config",
            ".construct/jobs.json",
            "a/../../x",
        ]) {
            await assert.rejects(tool("user", "read_file")({ path }), /outside/, path);
        }
        await assert.rejects(tool("user", "write_file")({ path: "node_modules/x.js", content: "" }), /can't change/);
    });

    void it("lets a recipe change the client and nothing that runs outside of it", async () => {
        const closed = [
            "construct/engine/main.ts",
            "package.json",
            ".claude/settings.json",
            "apps/web/vitest.config.ts",
            "apps/web/src/construct/host.ts",
            "apps/web/src/Construct/host.ts",
            "apps/web/src/construct./host.ts",
            "apps/web/src/construct/features/../host.ts",
        ];
        for (const path of closed) {
            await assert.rejects(tool("stranger", "write_file")({ path, content: "" }), /can't change|outside/, path);
        }
        assert.ok(isOpenToRecipes("apps/web/src/Notifier.ts"));
        assert.ok(isOpenToRecipes("apps/web/src/construct/features/new/index.ts"));
    });

    void it("gives a recipe nothing that runs programs", () => {
        const names = builderTools("stranger").map(({ name }) => name);
        assert.ok(!names.includes("check") && !names.includes("run_test"));
    });

    void it("finds and reads code", async () => {
        assert.match(await tool("user", "find_files")({ pattern: "construct/engine/ma*.ts" }), /main\.ts/);
        assert.match(await tool("user", "search")({ regex: "runLoop<", path: "construct/engine" }), /loop\.ts:\d+:/);
        assert.equal(await tool("user", "search")({ regex: "no_such_text_[0]" }), "Nothing matches.");
        assert.match(await tool("user", "read_file")({ path: "construct/agents.json", from: 2 }), /^2\t.*chat/);
    });
});

void describe("findSigns", () => {
    const alarms = (...lines: string[]): number =>
        findSigns(["+++ b/apps/web/src/x.ts", ...lines].join("\n")).filter(({ alarm }) => alarm).length;

    void it("notices what no ordinary feature needs", () => {
        assert.equal(alarms('+window.chrome.webview.postMessage({ method: "jobs.summon" });'), 1);
        assert.equal(alarms('+import { host } from "../../host";'), 1);
        assert.equal(alarms("+const t = client.getAccessToken();"), 1);
        assert.equal(alarms('+import { exec } from "node:child_process";'), 1);
        assert.equal(alarms('+const s = document.createElement("script");'), 1);
    });

    void it("stays quiet about ordinary code, and about what was taken out", () => {
        assert.equal(alarms("+const hostname = location.hostname;", "+dis.register(() => {});", "-eval(x)"), 0);
    });
});

void describe("recipes", () => {
    void it("accepts those that are here now", async () => {
        assert.deepEqual(findDoubles(await readRecipes()), []);
    });
});
