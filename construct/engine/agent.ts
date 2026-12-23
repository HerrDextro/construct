/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { ROOT } from "./git.ts";
import { canResume, runLoop } from "./loop.ts";
import { accountFor, type Account, NeedsKeyError } from "./models.ts";
import { builderTools, type Trust } from "./tools.ts";

/** Loads one of the prompts in construct/prompts. */
export const prompt = (name: string): string =>
    readFileSync(path.join(ROOT, "construct/prompts", `${name}.md`), "utf8");

export interface AgentRun<T> {
    result: Promise<{ output: T; sessionId: string }>;
    stop: () => void;
}

interface RunOptions {
    account: Account;
    /** The user turn, passed on stdin so that nothing in it is ever parsed as a flag. */
    input: string;
    schema: object;
    args: string[];
    onStep?: (step: string) => void;
}

function claudePath(): string {
    if (process.env.CONSTRUCT_CLAUDE) return process.env.CONSTRUCT_CLAUDE;
    const installed = path.join(os.homedir(), ".local/bin", process.platform === "win32" ? "claude.exe" : "claude");
    return existsSync(installed) ? installed : "claude";
}

/** Describes a tool call in a few words for the progress line. */
function describeTool(name: string, input: Record<string, unknown>): string | undefined {
    const file = typeof input.file_path === "string" ? path.basename(input.file_path) : "";
    switch (name) {
        case "Read":
            return `Reading ${file}`;
        case "Edit":
        case "Write":
            return `Editing ${file}`;
        case "Glob":
        case "Grep":
            return "Searching the code";
        case "Bash":
            return typeof input.description === "string" ? input.description : "Running a command";
        case "StructuredOutput":
            return undefined;
        default:
            return `Using ${name}`;
    }
}

/** Runs Claude Code headless, and returns its structured answer. */
function runClaude<T>({ account, input, schema, args, onStep }: RunOptions): AgentRun<T> {
    const child: ChildProcess = spawn(
        claudePath(),
        [
            "-p",
            "--model",
            account.model,
            ...(account.effort ? ["--effort", account.effort] : []),
            "--output-format",
            "stream-json",
            "--verbose",
            "--json-schema",
            JSON.stringify(schema),
            // Only what is configured here: no personal MCP servers, plugins or permission settings.
            "--strict-mcp-config",
            "--permission-prompts",
            "none",
            ...args,
        ],
        {
            cwd: ROOT,
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"],
            env: { ...process.env, ...(account.key ? { ANTHROPIC_API_KEY: account.key } : {}) },
        },
    );

    const result = new Promise<{ output: T; sessionId: string }>((resolve, reject) => {
        let buffered = "";
        let errors = "";
        let settled = false;

        const handleLine = (line: string): void => {
            let message;
            try {
                message = JSON.parse(line);
            } catch {
                return; // not every line is guaranteed to be a message
            }
            if (message.type === "assistant") {
                for (const block of message.message.content) {
                    if (block.type !== "tool_use") continue;
                    const step = describeTool(block.name, block.input);
                    if (step) onStep?.(step);
                }
            } else if (message.type === "result") {
                settled = true;
                if (message.is_error && /invalid api key/i.test(message.result)) {
                    reject(new NeedsKeyError("Anthropic doesn't accept that API key. Check it, or add another."));
                } else if (message.is_error || !message.structured_output) {
                    reject(new Error(message.result || "The agent stopped without giving an answer."));
                } else {
                    resolve({ output: message.structured_output, sessionId: message.session_id });
                }
            }
        };

        child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
            const lines = (buffered + chunk).split("\n");
            buffered = lines.pop()!;
            lines.forEach(handleLine);
        });
        child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (errors += chunk));
        child.on("error", (error: NodeJS.ErrnoException) =>
            reject(error.code === "ENOENT" ? new Error("Claude Code isn't installed, or isn't on your PATH.") : error),
        );
        child.on("close", () => {
            if (buffered) handleLine(buffered);
            if (!settled) reject(new Error(errors.trim().slice(-500) || "The agent was stopped."));
        });
    });

    child.stdin!.end(input);
    return { result, stop: () => child.kill() };
}

/** Runs any other model in Construct's own loop. */
function runOther<T>(options: Omit<Parameters<typeof runLoop>[0], "signal">): AgentRun<T> {
    const controller = new AbortController();
    return { result: runLoop<T>({ ...options, signal: controller.signal }), stop: () => controller.abort() };
}

/**
 * An agent that can only talk. Room messages are written by other people, so whatever reads them gets no tools, no
 * settings and no access to this checkout: there is nothing for a malicious message to make it do. Nothing is saved
 * to disk either, since the messages may be from an encrypted room.
 */
export function runTalker<T>(systemPrompt: string, input: string, schema: object): AgentRun<T> {
    const account = accountFor("chat");
    if (account.api !== "anthropic") {
        return runOther({ account, system: systemPrompt, input, schema, tools: [], remember: false });
    }
    return runClaude<T>({
        account,
        input,
        schema,
        args: ["--tools", "", "--setting-sources", "", "--no-session-persistence", "--system-prompt", systemPrompt],
    });
}

const CHANGE_CLIENT = [
    "--setting-sources",
    "project",
    "--permission-mode",
    "acceptEdits",
    "--tools",
    "Read,Edit,Write,Glob,Grep,Bash",
    "--allowedTools",
    "Bash(pnpm construct check)",
    "Bash(pnpm vitest run *)",
    "Bash(git diff *)",
    "Bash(git log *)",
    "Bash(git show *)",
    "Bash(git status *)",
];

/** Without commands, project settings or edits anywhere else. See isOpenToRecipes, which is checked again afterwards. */
const FOLLOW_RECIPE = [
    "--setting-sources",
    "",
    "--permission-mode",
    "manual",
    "--tools",
    "Read,Edit,Write,Glob,Grep",
    "--allowedTools",
    "Edit(apps/web/src/**)",
];

/** Whether a builder's earlier conversation can go on, which it cannot after changing to another kind of provider. */
export function canContinue(sessionId: string): boolean {
    const { api } = accountFor("build");
    return api === "anthropic" ? sessionId.startsWith("claude:") : canResume(sessionId, api);
}

interface BuilderOptions {
    input: string;
    schema: object;
    onStep: (step: string) => void;
    resume?: string;
    trust: Trust;
}

/**
 * An agent that edits this checkout. Only ever given what the user typed themselves, never room messages. What it gets
 * from a recipe was written by someone else, so then it can edit the client but not run anything.
 */
export function runBuilder<T>({ input, schema, onStep, resume, trust }: BuilderOptions): AgentRun<T> {
    const account = accountFor("build");
    const system = prompt(trust === "user" ? "builder" : "recipe-builder");
    if (account.api !== "anthropic") {
        const guide = readFileSync(path.join(ROOT, "CONSTRUCT.md"), "utf8");
        const everything = `${system}\n\nCONSTRUCT.md says:\n\n${guide}`;
        return runOther({
            account,
            system: everything,
            input,
            schema,
            tools: builderTools(trust),
            onStep,
            remember: true,
            resume,
        });
    }
    const run = runClaude<T>({
        account,
        input,
        schema,
        onStep,
        args: [
            "--append-system-prompt",
            system,
            ...(resume ? ["--resume", resume.replace("claude:", "")] : []),
            ...(trust === "user" ? CHANGE_CLIENT : FOLLOW_RECIPE),
        ],
    });
    return {
        ...run,
        result: run.result.then(({ output, sessionId }) => ({ output, sessionId: `claude:${sessionId}` })),
    };
}
