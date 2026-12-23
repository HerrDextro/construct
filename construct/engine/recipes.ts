/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Recipe } from "../../apps/web/src/construct/recipes/recipe.ts";
import { prompt, runTalker } from "./agent.ts";
import { dirtyFiles, git } from "./git.ts";
import { readRegistry } from "./registry.ts";
import { isOpenToRecipes } from "./tools.ts";

export type { Recipe };

const MAX_CODE = 150_000;

const DRAFT_SCHEMA = {
    type: "object",
    properties: { description: { type: "string" }, text: { type: "string" } },
    required: ["description", "text"],
};

/** Has an agent describe a finished feature so that someone else's agent can build it. */
export async function draftRecipe(entryId: string): Promise<{ description: string; text: string }> {
    const entry = (await readRegistry()).entries.find(({ id }) => id === entryId);
    if (!entry || entry.kind !== "feature") throw new Error("Only features can be shared.");
    const parts = await Promise.all(
        entry.changes.map(async ({ sha }) => {
            const asked = await git(["show", "-s", "--format=%(trailers:key=Construct-Prompt,valueonly)", sha]);
            const code = await git(["show", "--format=", "--no-renames", sha, "--", "apps/web/src", ":!*.test.*"]);
            return (asked.trim() ? `The user asked: ${asked.trim()}\n\n` : "") + code;
        }),
    );
    const code = parts.join("\n\n---\n\n");
    if (code.length > MAX_CODE) throw new Error("This feature is too big to describe in one recipe.");
    const input = `Name: ${entry.name}\nSummary: ${entry.summary}\n\n${code}`;
    const { output } = await runTalker<{ description: string; text: string }>(
        prompt("recipe-writer"),
        input,
        DRAFT_SCHEMA,
    ).result;
    // Shown to the user to correct, so this only tidies up what is certain to be refused.
    const description = output.description.replace(/\s+/g, " ").trim();
    return { description, text: output.text.trim() };
}

/** Places in new code that decide what the reviewer looks at first. `alarm`: the user has to hear of these anyway. */
const SIGNS: { pattern: RegExp; what: string; alarm?: string }[] = [
    {
        pattern: /chrome\s*(?:\?\.|\.)\s*webview|\btellShell\b|\bhost\s*\.\s*call\b|\/(?:host|agents)(?:\.ts)?["']/,
        what: "talks to the app outside the page",
        alarm: "It talks to the part of Construct outside the chat window, which can change the client and start programs.",
    },
    {
        pattern: /access_?token|pickle_?key|recovery_?key|secret_?storage|exportRoomKeys|getOpenIdToken/i,
        what: "handles a token or key",
        alarm: "It uses your login or your encryption keys. Someone who gets hold of those can read your messages.",
    },
    {
        pattern: /\beval\s*\(|\bFunction\s*\(|createElement\(\s*["'`](?:script|iframe)|webpackIgnore|\bimportScripts\b/,
        what: "runs code from text or from elsewhere",
        alarm: "It can load and run other code, so what it does could change later without anyone noticing.",
    },
    {
        pattern:
            /["'`]node:|["'`](?:child_process|fs|fs\/promises|net|http|https|os)["'`]|\bprocess\.(?:env|binding)\b/,
        what: "uses parts of Node.js",
        alarm: "It reaches for files or programs on your PC.",
    },
    { pattern: /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|RTCPeer/, what: "uses the network" },
    { pattern: /\b(?:https?|wss?):\/\//, what: "names a web address" },
    { pattern: /innerHTML|insertAdjacentHTML|document\.write/, what: "writes HTML" },
    { pattern: /\.(?:src|href|action|srcset)\s*=[^=]|\burl\(/, what: "loads or links to something" },
    {
        pattern:
            /\b(?:send(?:Message|Event|StateEvent|ToDevice)|redactEvent|invite|leave|joinRoom|setAccountData)\s*\(/,
        what: "acts on the account",
    },
    {
        pattern: /\\x[0-9a-f]{2}|\\u\{?[0-9a-f]{4}|\batob\s*\(|fromCharCode|fromCodePoint/i,
        what: "spells out text in codes",
    },
];

/** Everything in a diff that a search can find. Only looks at what was added. */
export function findSigns(diff: string): { where: string; what: string; alarm?: string }[] {
    const found = [];
    let file = "";
    for (const line of diff.split("\n")) {
        if (line.startsWith("+++ ")) file = line.slice(6);
        else if (line.startsWith("Binary files")) {
            found.push({ where: line, what: "is not text", alarm: "It adds a file that can't be read as text." });
        } else if (line.startsWith("+")) {
            for (const { pattern, what, alarm } of SIGNS) {
                if (pattern.test(line))
                    found.push({ where: `${file}: ${line.slice(1).trim().slice(0, 200)}`, what, alarm });
            }
        }
    }
    return found;
}

const REVIEW_SCHEMA = {
    type: "object",
    properties: {
        verdict: { type: "string", enum: ["fine", "concerns"] },
        concerns: { type: "array", items: { type: "string" } },
    },
    required: ["verdict", "concerns"],
};

/**
 * Looks over what an agent made of someone else's recipe, before any of it runs. A search finds the plainest signs, and
 * a second agent without any tools reads all of it. Returns what the user should know first, or nothing.
 */
export async function review(recipe: Recipe, accepted: readonly string[]): Promise<string[]> {
    const outside = (await dirtyFiles()).filter((file) => !isOpenToRecipes(file));
    if (outside.length > 0) throw new Error(`The agent changed files a recipe may not touch: ${outside.join(", ")}.`);

    await git(["add", "--all"]);
    const diff = await git(["diff", "--cached", "--no-renames", "--no-ext-diff"]);
    await git(["reset", "--quiet"]);
    const signs = findSigns(diff);
    const alarms = new Set(signs.flatMap(({ alarm }) => alarm ?? []));
    if (diff.length > MAX_CODE) {
        alarms.add("It is too much code to check, far more than a recipe like this should need.");
    } else {
        const input = [
            `<recipe name=${JSON.stringify(recipe.name)}>\n${recipe.text}\n</recipe>`,
            signs.length > 0 && `Worth a look:\n${signs.map(({ where, what }) => `- ${what}: ${where}`).join("\n")}`,
            accepted.length > 0 && `The user knows about these and accepts them:\n${accepted.join("\n")}`,
            `<changes>\n${diff}\n</changes>`,
        ];
        const { output } = await runTalker<{ verdict: string; concerns: string[] }>(
            prompt("recipe-reviewer"),
            input.filter(Boolean).join("\n\n"),
            REVIEW_SCHEMA,
        ).result;
        for (const concern of output.concerns) alarms.add(String(concern));
        if (output.verdict !== "fine" && output.concerns.length === 0)
            alarms.add("The agent that checked it had doubts.");
    }
    return [...alarms].filter((alarm) => !accepted.includes(alarm));
}

/** What a builder gets to see of a recipe. Its text cannot contain tags, so it cannot step outside of these. */
export const asRequest = (recipe: Recipe): string =>
    `Build the feature with the id \`${recipe.id}\` from this recipe.\n\n<recipe name=${JSON.stringify(recipe.name)}>\n${recipe.text}\n</recipe>`;
