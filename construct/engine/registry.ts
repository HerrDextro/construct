/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { git } from "./git.ts";

/** Lines added and removed in one file. */
export interface FileChange {
    path: string;
    added: number;
    removed: number;
}

/** One commit made on top of Element. */
export interface Change {
    sha: string;
    date: string;
    subject: string;
    files: FileChange[];
}

/**
 * Everything done over base Element, grouped by feature. This is derived from git rather than kept in a file of its
 * own: a commit joins a feature through a `Construct-Feature: <id>` trailer, so changes made from any tool are listed
 * and the registry cannot drift from the code.
 */
export interface RegistryEntry {
    /** Feature id, or the commit hash for a change that belongs to no feature. */
    id: string;
    kind: "feature" | "core" | "loose";
    name: string;
    summary: string;
    /** What was typed after /summon, if that is how it was made. */
    prompt?: string;
    /** The recipe it was built from, if someone else thought of it. */
    recipe?: string;
    state: "active" | "removed";
    changes: Change[];
}

export interface Registry {
    base: { tag: string; date: string };
    head: string;
    entries: RegistryEntry[];
    /** Net difference from Element. */
    totals: { files: number; added: number; removed: number };
}

const FIELD = "\x1f";
const RECORD = "\x1e";
const TRAILERS = ["Feature", "Name", "Prompt", "Recipe", "Removes", "Restores"] as const;
type Trailer = (typeof TRAILERS)[number];

interface Commit extends Change {
    body: string;
    trailers: Partial<Record<Trailer, string>>;
}

function parseNumstat(text: string): FileChange[] {
    return text
        .split("\n")
        .map((line) => line.split("\t"))
        .filter((parts) => parts.length === 3)
        .map(([added, removed, path]) => ({ path, added: Number(added) || 0, removed: Number(removed) || 0 }));
}

/**
 * Reads the `Construct-` lines of a commit message. Not left to git, which only looks in the last paragraph: tools that
 * sign their commits often add a paragraph of their own after it.
 */
export function readTrailers(body: string): Commit["trailers"] {
    const trailers: Commit["trailers"] = {};
    for (const key of TRAILERS) {
        const value = body.match(new RegExp(`^Construct-${key}:(.+)$`, "m"))?.[1].trim();
        if (value) trailers[key] = value;
    }
    return trailers;
}

/** Commits on top of Element, oldest first. Merges of Element itself are not ours, so they are left out. */
async function readCommits(): Promise<Commit[]> {
    const format = `${RECORD}%H${FIELD}%cI${FIELD}%s${FIELD}%b${FIELD}`;
    const out = await git([
        "log",
        "--no-merges",
        "--reverse",
        "--numstat",
        "--no-renames",
        `--format=${format}`,
        "upstream..HEAD",
    ]);

    return out
        .split(RECORD)
        .slice(1)
        .map((record) => {
            const [sha, date, subject, body, numstat] = record.split(FIELD);
            return { sha, date, subject, body, trailers: readTrailers(body), files: parseNumstat(numstat) };
        })
        .filter((commit) => commit.files.length > 0);
}

/** The prose of a commit message, without its trailers. */
function prose(body: string): string {
    return body
        .split("\n")
        .filter((line) => !/^(Construct-\w+|Co-Authored-By|Signed-off-by):/i.test(line))
        .join("\n")
        .trim();
}

/** Groups commits into registry entries. Exported for tests. */
export function groupCommits(commits: Commit[]): RegistryEntry[] {
    const entries = new Map<string, RegistryEntry>();
    for (const { body, trailers, ...change } of commits) {
        const target = trailers.Removes ?? trailers.Restores;
        const existing = entries.get(target ?? trailers.Feature ?? change.sha);
        if (existing) {
            if (trailers.Removes) existing.state = "removed";
            else existing.state = "active";
            existing.changes.push(change);
            if (!target && trailers.Name) existing.name = trailers.Name;
            continue;
        }
        const id = trailers.Feature ?? change.sha;
        entries.set(id, {
            id,
            kind: id === "core" ? "core" : trailers.Feature ? "feature" : "loose",
            name: trailers.Name ?? change.subject,
            summary: prose(body),
            prompt: trailers.Prompt,
            recipe: trailers.Recipe,
            state: "active",
            changes: [change],
        });
    }
    return [...entries.values()];
}

/** The Element release Construct is currently built on. */
export async function readBase(): Promise<Registry["base"]> {
    const out = await git(["log", "-1", `--format=%(trailers:key=Element-Tag,valueonly)${FIELD}%cI`, "upstream"]);
    const [tag, date] = out.split(FIELD);
    return { tag: tag.trim(), date: date.trim() };
}

export async function readRegistry(): Promise<Registry> {
    const [base, head, commits, diff] = await Promise.all([
        readBase(),
        git(["rev-parse", "HEAD"]),
        readCommits(),
        git(["diff", "--numstat", "--no-renames", "upstream", "HEAD"]),
    ]);
    const files = parseNumstat(diff);
    return {
        base,
        head: head.trim(),
        entries: groupCommits(commits),
        totals: {
            files: files.length,
            added: files.reduce((sum, file) => sum + file.added, 0),
            removed: files.reduce((sum, file) => sum + file.removed, 0),
        },
    };
}

const MAX_DIFF_CHARS = 200_000;

/** The patch a commit made to one file. */
export async function readDiff(sha: string, path: string): Promise<string> {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("Not a commit hash");
    const diff = await git(["show", "--format=", "--no-renames", sha, "--", `:(literal)${path}`]);
    return diff.length > MAX_DIFF_CHARS
        ? diff.slice(0, MAX_DIFF_CHARS) + "\n… cut off: this file's diff is very long"
        : diff;
}
