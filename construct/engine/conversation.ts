/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Account, authorization, NeedsKeyError } from "./models.ts";

/** Something the model can do. Parameters are a JSON schema. */
export interface Tool {
    name: string;
    description: string;
    parameters: object;
}

export interface ToolCall {
    id: string;
    name: string;
    /** Undefined if the model wrote something that is not JSON. */
    input: Record<string, unknown> | undefined;
}

export interface Turn {
    text: string;
    calls: ToolCall[];
}

/** A conversation as the service wants to see it again, so that it can be saved and picked up later. */
export interface Transcript {
    api: Account["api"];
    items: any[];
}

const TIMEOUT_MS = 10 * 60 * 1000;
const RETRIES = 4;
/** About as much text as models with a modest memory can hold. Older results are dropped beyond this. */
const MAX_CHARS = 450_000;
const DROPPED = "(left out to save space; ask for it again if you need it)";

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener("abort", () => (clearTimeout(timer), reject(new Error("Stopped."))), { once: true });
    });

function parse(text: string): Record<string, unknown> | undefined {
    try {
        const value = JSON.parse(text || "{}");
        return typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;
    } catch {
        return undefined;
    }
}

/** Talks to a model over HTTP, in either of OpenAI's two formats. */
export class Conversation {
    public readonly transcript: Transcript;
    private readonly account: Account;
    private readonly system: string;
    private readonly tools: readonly Tool[];
    private readonly signal: AbortSignal;
    /** Turned off for models that turn out not to have it. */
    private useEffort = true;

    public constructor(
        account: Account,
        system: string,
        tools: readonly Tool[],
        signal: AbortSignal,
        earlier?: Transcript,
    ) {
        this.account = account;
        this.system = system;
        this.tools = tools;
        this.signal = signal;
        this.transcript = earlier?.api === account.api ? earlier : { api: account.api, items: [] };
    }

    public say(text: string): void {
        this.transcript.items.push({ role: "user", content: text });
    }

    public answer(call: ToolCall, output: string): void {
        this.transcript.items.push(
            this.account.api === "responses"
                ? { type: "function_call_output", call_id: call.id, output }
                : { role: "tool", tool_call_id: call.id, content: output },
        );
    }

    /** Lets the model speak. What it says is passed back exactly as it came: some services sign their thoughts. */
    public async next(): Promise<Turn> {
        this.trim();
        const { items } = this.transcript;
        if (this.account.api === "responses") {
            const { output = [] } = await this.request("responses", {
                model: this.account.model,
                instructions: this.system,
                input: items,
                store: false,
                tools: this.tools.map((tool) => ({ type: "function", strict: false, ...tool })),
                ...(this.useEffort && this.account.effort ? { reasoning: { effort: this.account.effort } } : {}),
            });
            items.push(...output);
            const text = output
                .filter((item: any) => item.type === "message")
                .flatMap((item: any) => item.content.map((part: any) => part.text ?? part.refusal ?? ""));
            const calls = output
                .filter((item: any) => item.type === "function_call")
                .map((item: any) => ({ id: item.call_id, name: item.name, input: parse(item.arguments) }));
            return { text: text.join("\n"), calls };
        }

        const { choices } = await this.request("chat/completions", {
            model: this.account.model,
            messages: [{ role: "system", content: this.system }, ...items],
            tools: this.tools.map((tool) => ({ type: "function", function: tool })),
        });
        const message = choices?.[0]?.message;
        if (!message) throw new Error(`${this.account.name} gave an empty answer.`);
        items.push({ ...message, role: "assistant", content: message.content ?? "" });
        return {
            text: message.content ?? "",
            calls: (message.tool_calls ?? []).map((call: any) => ({
                id: call.id,
                name: call.function.name,
                input: typeof call.function.arguments === "string" ? parse(call.function.arguments) : undefined,
            })),
        };
    }

    private async request(path: string, body: object): Promise<any> {
        const { url, name, model } = this.account;
        for (let attempt = 0; ; attempt++) {
            let response: Response;
            try {
                response = await fetch(`${url}/${path}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", ...authorization(this.account) },
                    body: JSON.stringify(body),
                    signal: AbortSignal.any([this.signal, AbortSignal.timeout(TIMEOUT_MS)]),
                });
            } catch (error) {
                if (this.signal.aborted) throw new Error("Stopped.");
                if (attempt < RETRIES && (error as Error).name !== "TimeoutError") {
                    await wait(2000 * 2 ** attempt, this.signal);
                    continue;
                }
                throw new Error(`${name} can't be reached. Check your connection, and that it is running.`);
            }
            if (response.ok) return response.json();

            const text = await response.text();
            const reason = parse(text)?.error as { message?: string } | string | undefined;
            const detail = (typeof reason === "string" ? reason : reason?.message) ?? text.slice(0, 300);
            if (response.status === 401) {
                throw new NeedsKeyError(`${name} doesn't accept that API key. Check it, or add another.`);
            }
            if (response.status === 400 && "reasoning" in body && /reasoning|effort/i.test(detail)) {
                this.useEffort = false;
                const { reasoning: _, ...rest } = body;
                body = rest;
                continue;
            }
            const passing = response.status === 429 || response.status >= 500;
            // Running out of credit is also a 429, and waiting does not help with that.
            if (passing && attempt < RETRIES && !/quota|billing|credit/i.test(detail)) {
                const asked = Number(response.headers.get("retry-after")) * 1000;
                await wait(Math.min(asked || 2000 * 2 ** attempt, 60_000), this.signal);
                continue;
            }
            throw new Error(`${name} couldn't run ${model}: ${detail}`);
        }
    }

    /** Drops the contents of the oldest tool results once a conversation gets too long to send. */
    private trim(): void {
        const { items } = this.transcript;
        let size = JSON.stringify(items).length;
        for (const item of items) {
            if (size <= MAX_CHARS) return;
            const key = item.type === "function_call_output" ? "output" : item.role === "tool" ? "content" : undefined;
            if (!key || item[key].length <= DROPPED.length) continue;
            size -= item[key].length;
            item[key] = DROPPED;
        }
    }
}
