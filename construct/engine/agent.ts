/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { ROOT, STATE_DIR } from "./git.ts";

/** Which model does what. Kept in a file of its own so it can be changed without touching code. */
interface AgentConfig {
    model: string;
    effort: string;
}

const agentConfig = (role: "chat" | "build"): AgentConfig =>
    JSON.parse(readFileSync(path.join(ROOT, "construct/agents.json"), "utf8"))[role];

/** Loads one of the prompts in construct/prompts. */
export const prompt = (name: string): string =>
    readFileSync(path.join(ROOT, "construct/prompts", `${name}.md`), "utf8");

export interface AgentRun<T> {
    result: Promise<{ output: T; sessionId: string }>;
    stop: () => void;
}

interface RunOptions {
    role: "chat" | "build";
    /** The user turn, passed on stdin so that nothing in it is ever parsed as a flag. */
    input: string;
    schema: object;
    args: string[];
    onStep?: (step: string) => void;
}

/** Thrown when there is no working account to run agents with, so that the page can offer to add one. */
export class NeedsKeyError extends Error {
    public constructor(message = "Agents run on Claude, so they need an Anthropic API key.") {
        super(message);
    }
}

/**
 * Agents run on an API key. The exception is `.construct/local.json` with `{"useClaudeCodeLogin": true}`, for people
 * working on Construct itself with their own Claude Code. Anthropic does not allow products to run on their users'
 * Claude subscriptions, so the app never offers this, and the file is never committed or shipped.
 */
function requireAccount(): void {
    if (process.env.ANTHROPIC_API_KEY) return;
    try {
        const local = JSON.parse(readFileSync(path.join(STATE_DIR, "local.json"), "utf8"));
        if (local.useClaudeCodeLogin === true) return;
    } catch {
        // no local settings
    }
    throw new NeedsKeyError();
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
function run<T>({ role, input, schema, args, onStep }: RunOptions): AgentRun<T> {
    requireAccount();
    const { model, effort } = agentConfig(role);
    const child: ChildProcess = spawn(
        claudePath(),
        [
            "-p",
            "--model",
            model,
            "--effort",
            effort,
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
        { cwd: ROOT, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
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

/**
 * An agent that can only talk. Room messages are written by other people, so whatever reads them gets no tools, no
 * settings and no access to this checkout: there is nothing for a malicious message to make it do. Nothing is saved
 * to disk either, since the messages may be from an encrypted room.
 */
export function runTalker<T>(systemPrompt: string, input: string, schema: object): AgentRun<T> {
    return run<T>({
        role: "chat",
        input,
        schema,
        args: ["--tools", "", "--setting-sources", "", "--no-session-persistence", "--system-prompt", systemPrompt],
    });
}

/** An agent that edits this checkout. Only ever given what the user typed themselves, never room messages. */
export function runBuilder<T>(
    input: string,
    schema: object,
    onStep: (step: string) => void,
    resume?: string,
): AgentRun<T> {
    return run<T>({
        role: "build",
        input,
        schema,
        onStep,
        args: [
            "--setting-sources",
            "project",
            "--append-system-prompt",
            prompt("builder"),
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
            ...(resume ? ["--resume", resume] : []),
        ],
    });
}
