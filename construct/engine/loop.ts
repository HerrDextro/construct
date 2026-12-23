/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { Conversation, type Tool, type Transcript } from "./conversation.ts";
import { STATE_DIR } from "./git.ts";
import { type Account } from "./models.ts";
import { shorten } from "./tools.ts";

const SESSIONS = path.join(STATE_DIR, "sessions");
const KEEP_SESSIONS = 20;
const MAX_TURNS = 150;
const MAX_NUDGES = 3;
const ANSWER = "give_answer";

interface Schema {
    properties: Record<string, { type?: string; enum?: string[]; pattern?: string }>;
    required: string[];
}

/** Says what is wrong with an answer, or nothing if it is as asked. */
export function misfit(value: Record<string, unknown> | undefined, schema: object): string | undefined {
    if (!value) return "It isn't valid JSON.";
    const { properties, required } = schema as Schema;
    for (const key of required) {
        if (value[key] === undefined) return `\`${key}\` is missing.`;
    }
    for (const [key, { type, enum: options, pattern }] of Object.entries(properties)) {
        const given = value[key];
        if (given === undefined) continue;
        const kind = Array.isArray(given) ? "array" : typeof given;
        if (type && kind !== type) return `\`${key}\` has to be of type ${type}.`;
        if (options && !options.includes(given as string)) return `\`${key}\` has to be one of ${options.join(", ")}.`;
        if (pattern && !new RegExp(pattern).test(given as string)) return `\`${key}\` has to match ${pattern}.`;
    }
}

/** Reads an answer written as plain text, which smaller models tend to do in spite of being asked not to. */
export function readAnswer(text: string, schema: object): Record<string, unknown> | undefined {
    const { properties, required } = schema as Schema;
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    try {
        const value = JSON.parse(json ?? "");
        if (!misfit(value, schema)) return value;
    } catch {
        // just text
    }
    // With nothing but one piece of text to give, that is what this must be.
    if (required.length === 1 && properties[required[0]].type === "string" && text.trim() && !json) {
        return { [required[0]]: text.trim() };
    }
}

interface RunnableTool extends Tool {
    step: (input: Record<string, unknown>) => string;
    run: (input: Record<string, unknown>) => Promise<string>;
}

interface LoopOptions {
    account: Account;
    system: string;
    input: string;
    schema: object;
    tools: readonly RunnableTool[];
    onStep?: (step: string) => void;
    signal: AbortSignal;
    /** Keeps the conversation, so that it can be continued. */
    remember: boolean;
    resume?: string;
}

const fileOf = (id: string): string => path.join(SESSIONS, `${id}.json`);

function load(id: string | undefined): Transcript | undefined {
    try {
        return id && /^[\w-]+$/.test(id) ? JSON.parse(fs.readFileSync(fileOf(id), "utf8")) : undefined;
    } catch {
        return undefined; // cleaned up since
    }
}

function save(id: string, transcript: Transcript): void {
    fs.mkdirSync(SESSIONS, { recursive: true });
    fs.writeFileSync(fileOf(id), JSON.stringify(transcript));
    const files = fs.readdirSync(SESSIONS).map((name) => path.join(SESSIONS, name));
    const oldestFirst = files.sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
    for (const file of oldestFirst.slice(0, -KEEP_SESSIONS)) fs.rmSync(file, { force: true });
}

/** Whether there is a conversation to pick up again. */
export const canResume = (id: string, api: Account["api"]): boolean => load(id)?.api === api;

/** Runs a model with tools until it gives its answer. For every provider except Anthropic, which has Claude Code. */
export async function runLoop<T>(options: LoopOptions): Promise<{ output: T; sessionId: string }> {
    const { account, system, input, schema, tools, onStep, signal, remember, resume } = options;
    const answer: Tool = {
        name: ANSWER,
        description: "Gives your answer and ends your work. Call this once, when you are completely done.",
        parameters: schema,
    };
    const conversation = new Conversation(account, system, [...tools, answer], signal, load(resume));
    const sessionId = resume && conversation.transcript.items.length > 0 ? resume : randomUUID();
    conversation.say(input);

    let nudges = 0;
    for (let turn = 0; turn < MAX_TURNS; turn++) {
        const { text, calls } = await conversation.next();
        let output: Record<string, unknown> | undefined;
        for (const call of calls) {
            if (call.name === ANSWER) {
                const problem = misfit(call.input, schema);
                conversation.answer(call, problem ?? "Thanks.");
                if (!problem) output = call.input;
                else if (nudges++ >= MAX_NUDGES) throw new Error(`${account.model} didn't give a usable answer.`);
                continue;
            }
            conversation.answer(call, await callTool(tools, call.name, call.input, onStep));
            if (signal.aborted) throw new Error("Stopped.");
        }
        if (calls.length === 0) {
            output = readAnswer(text, schema);
            if (!output) {
                if (nudges++ >= MAX_NUDGES) throw new Error(`${account.model} didn't give a usable answer.`);
                conversation.say(`Go on if you aren't done. If you are, call \`${ANSWER}\`.`);
            }
        }
        if (output) {
            if (remember) save(sessionId, conversation.transcript);
            return { output: output as T, sessionId };
        }
    }
    throw new Error(`${account.model} kept working without finishing. A stronger model may do better.`);
}

async function callTool(
    tools: readonly RunnableTool[],
    name: string,
    input: Record<string, unknown> | undefined,
    onStep?: (step: string) => void,
): Promise<string> {
    const tool = tools.find((each) => each.name === name);
    if (!tool) return `There is no tool called ${name}.`;
    if (!input) return "That isn't valid JSON.";
    onStep?.(tool.step(input));
    try {
        return shorten(await tool.run(input));
    } catch (error) {
        return `That didn't work: ${(error as Error).message}`;
    }
}
