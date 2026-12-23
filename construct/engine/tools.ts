/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fs from "node:fs/promises";
import path from "node:path";

import { StepError, test, testFile, typecheck } from "./build.ts";
import { type Tool } from "./conversation.ts";
import { git, ROOT } from "./git.ts";

/** What a builder may do to the checkout. `stranger`: it follows a recipe someone else wrote. */
export type Trust = "user" | "stranger";

const MAX_OUTPUT = 40_000;
const READ_LINES = 1500;

const inside = (folder: string, file: string): boolean => file.startsWith(`${folder}/`);

/**
 * Whether a recipe may change a file: only the client itself, and not the parts of Construct that can start agents,
 * build or update. So none of it can run on the PC outside the page.
 */
export function isOpenToRecipes(path: string): boolean {
    const file = path.toLowerCase(); // Windows does not tell the two apart
    if (!inside("apps/web/src", file)) return false;
    return !inside("apps/web/src/construct", file) || inside("apps/web/src/construct/features", file);
}

/** Turns what the model wrote into a path in the checkout, or throws. Links are followed first, to not be fooled. */
async function locate(given: unknown, trust: Trust, change: boolean): Promise<{ full: string; name: string }> {
    if (typeof given !== "string" || !given) throw new Error("`path` is missing.");
    const full = path.resolve(ROOT, given);
    let existing = full;
    while (!(await fs.lstat(existing).catch(() => null)) && path.dirname(existing) !== existing) {
        existing = path.dirname(existing);
    }
    const real = path.join(await fs.realpath(existing), path.relative(existing, full));
    const name = path.relative(ROOT, full).replaceAll("\\", "/");
    const parts = name.toLowerCase().split("/");
    const hidden = parts.some((part) => [".git", ".construct"].includes(part));
    // Windows has more than one way to spell a name: "construct." is the same folder as "construct".
    const disguised = parts.some((part) => /[:~]|[. ]$/.test(part) && part !== "..");
    if (path.isAbsolute(name) || parts[0] === ".." || hidden || disguised) {
        throw new Error("That is outside of what you can use.");
    }
    if (change) {
        const moved = path.relative(await fs.realpath(ROOT), real).replaceAll("\\", "/") !== name;
        const allowed = trust === "user" ? !parts.includes("node_modules") : isOpenToRecipes(name);
        if (moved || !allowed) throw new Error(`You can't change ${name}.`);
    }
    return { full, name };
}

const text = (value: unknown, name: string): string => {
    if (typeof value !== "string") throw new Error(`\`${name}\` is missing.`);
    return value;
};

const string = (description: string): object => ({ type: "string", description });
const object = (properties: object, required: string[]): object => ({ type: "object", properties, required });

interface BuilderTool extends Tool {
    /** What to show the user while it runs. */
    step: (input: Record<string, unknown>) => string;
    run: (input: Record<string, unknown>) => Promise<string>;
}

const nameOf = (value: unknown): string => (typeof value === "string" ? path.basename(value) : "a file");

/** The tools of an agent that changes the client, for models that do not run in Claude Code. */
export function builderTools(trust: Trust): BuilderTool[] {
    const files: BuilderTool[] = [
        {
            name: "find_files",
            description: "Lists files whose path matches a pattern, such as `apps/web/src/**/*Notif*.ts`.",
            parameters: object({ pattern: string("Glob pattern, from the root of the repository") }, ["pattern"]),
            step: () => "Searching the code",
            run: async ({ pattern }) => {
                const glob = text(pattern, "pattern").replaceAll("\\", "/");
                const all = (await git(["ls-files", "--cached", "--others", "--exclude-standard"])).split("\n");
                const found = all.filter((file) => file && path.posix.matchesGlob(file, glob));
                return found.slice(0, 300).join("\n") || "Nothing matches.";
            },
        },
        {
            name: "search",
            description:
                "Finds lines in the code that match a regular expression. Shows the file, line number and line.",
            parameters: object(
                {
                    regex: string("Extended regular expression"),
                    path: string("Folder or file to look in. Everything by default"),
                },
                ["regex"],
            ),
            step: () => "Searching the code",
            run: async ({ regex, path: where }) => {
                const { name } = await locate(where ?? "apps/web/src", trust, false);
                const args = [
                    "grep",
                    "--untracked",
                    "-nIE",
                    "-e",
                    text(regex, "regex"),
                    "--",
                    `:(literal)${name || "."}`,
                ];
                const out = await git(args).catch((error: Error) => {
                    if (error.message.startsWith("Command failed")) return ""; // how git says there are no matches
                    throw error;
                });
                const lines = out.split("\n").filter(Boolean);
                const shown = lines.slice(0, 200).map((line) => line.slice(0, 300));
                if (lines.length > shown.length) shown.push(`… and ${lines.length - shown.length} more lines`);
                return shown.join("\n") || "Nothing matches.";
            },
        },
        {
            name: "read_file",
            description: `Shows a file with line numbers, ${READ_LINES} lines at a time.`,
            parameters: object(
                {
                    path: string("Path from the root of the repository"),
                    from: { type: "integer", description: "First line" },
                },
                ["path"],
            ),
            step: ({ path: file }) => `Reading ${nameOf(file)}`,
            run: async ({ path: file, from }) => {
                const { full } = await locate(file, trust, false);
                const lines = (await fs.readFile(full, "utf8")).split("\n");
                const start = Math.max(1, Number(from) || 1);
                const shown = lines.slice(start - 1, start - 1 + READ_LINES).map((line, i) => `${start + i}\t${line}`);
                const rest = lines.length - (start - 1 + shown.length);
                return shown.join("\n") + (rest > 0 ? `\n… ${rest} more lines, from ${start + shown.length}` : "");
            },
        },
        {
            name: "edit_file",
            description:
                "Replaces a piece of text in a file. `old` must be in it exactly once, without the line numbers that read_file shows.",
            parameters: object(
                {
                    path: string("Path from the root of the repository"),
                    old: string("Text to replace"),
                    new: string("Text to put there"),
                },
                ["path", "old", "new"],
            ),
            step: ({ path: file }) => `Editing ${nameOf(file)}`,
            run: async ({ path: file, old, new: replacement }) => {
                const { full, name } = await locate(file, trust, true);
                const before = await fs.readFile(full, "utf8");
                const pieces = before.split(text(old, "old"));
                if (!old || pieces.length !== 2) {
                    throw new Error(
                        pieces.length > 2
                            ? "`old` is in there more than once. Include more around it."
                            : "`old` isn't in there.",
                    );
                }
                await fs.writeFile(full, pieces.join(text(replacement, "new")));
                return `Changed ${name}.`;
            },
        },
        {
            name: "write_file",
            description: "Makes a file, or replaces all of it.",
            parameters: object(
                { path: string("Path from the root of the repository"), content: string("All of its text") },
                ["path", "content"],
            ),
            step: ({ path: file }) => `Editing ${nameOf(file)}`,
            run: async ({ path: file, content }) => {
                const { full, name } = await locate(file, trust, true);
                await fs.mkdir(path.dirname(full), { recursive: true });
                await fs.writeFile(full, text(content, "content"));
                return `Wrote ${name}.`;
            },
        },
        {
            name: "delete_file",
            description: "Deletes one file.",
            parameters: object({ path: string("Path from the root of the repository") }, ["path"]),
            step: ({ path: file }) => `Deleting ${nameOf(file)}`,
            run: async ({ path: file }) => {
                const { full, name } = await locate(file, trust, true);
                await fs.unlink(full);
                return `Deleted ${name}.`;
            },
        },
    ];
    // Tests are programs. What came out of someone else's recipe only gets to run after it has been looked over.
    if (trust === "stranger") return files;
    const report = (work: Promise<void>): Promise<string> =>
        work.then(
            () => "All good.",
            (error) => {
                if (error instanceof StepError) return `${error.message}\n\n${error.output}`;
                throw error;
            },
        );
    return [
        ...files,
        {
            name: "check",
            description: "Checks all types and runs all of Construct's tests, as `pnpm construct check` does.",
            parameters: object({}, []),
            step: () => "Checking its work",
            run: () => report(typecheck().then(test)),
        },
        {
            name: "run_test",
            description: "Runs one test file of the web app.",
            parameters: object(
                { path: string("Path from the root of the repository, ending in .test.ts or .test.tsx") },
                ["path"],
            ),
            step: ({ path: file }) => `Testing ${nameOf(file)}`,
            run: async ({ path: file }) => {
                const { full, name } = await locate(file, trust, false);
                if (!inside("apps/web/src", name)) throw new Error("Only tests in apps/web/src can be run.");
                return report(testFile(full));
            },
        },
    ];
}

/** Shortens a result from the middle, since what matters is usually at the ends. */
export function shorten(output: string): string {
    if (output.length <= MAX_OUTPUT) return output;
    const half = MAX_OUTPUT / 2;
    return `${output.slice(0, half)}\n… ${output.length - MAX_OUTPUT} characters left out …\n${output.slice(-half)}`;
}
