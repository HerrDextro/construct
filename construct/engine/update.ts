/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

import { git, ROOT } from "./git.ts";
import { readBase, readRegistry } from "./registry.ts";

const ELEMENT_URL = "https://github.com/element-hq/element-web.git";

export interface UpdateCheck {
    current: string;
    /** The newest release, or null when already on it. */
    latest: string | null;
    /** Files both sides changed in ways git cannot combine, with the features they belong to. */
    conflicts: { path: string; features: string[] }[];
    /** What Element says changed, newest first. */
    notes: string[];
}

const versionOf = (tag: string): number[] => tag.slice(1).split(".").map(Number);

function compareTags(a: string, b: string): number {
    const [left, right] = [versionOf(a), versionOf(b)];
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

async function latestTag(): Promise<string> {
    const out = await git(["ls-remote", "--tags", "--refs", ELEMENT_URL, "v*"]);
    const tags = [...out.matchAll(/refs\/tags\/(v\d+\.\d+\.\d+)$/gm)].map((match) => match[1]);
    if (tags.length === 0) throw new Error("Couldn't find any Element releases.");
    return tags.sort(compareTags).at(-1)!;
}

/** Fetches a release and squashes it onto our copy of Element, without moving any branch yet. */
async function importRelease(tag: string): Promise<string> {
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`Not an Element release: ${tag}`);
    const ref = `refs/element/${tag}`;
    await git(["fetch", "--quiet", "--no-tags", "--depth=1", ELEMENT_URL, `+refs/tags/${tag}:${ref}`]);
    const source = (await git(["rev-parse", `${ref}^{commit}`])).trim();
    const message = `Import Element ${tag}\n\nSquashed snapshot of ${ELEMENT_URL}\n\nElement-Tag: ${tag}\nElement-Commit: ${source}\n`;
    return (await git(["commit-tree", `${source}^{tree}`, "-p", "upstream"], message)).trim();
}

/** Files that would conflict, ignoring those Construct deleted: those simply stay deleted. */
async function findConflicts(release: string): Promise<string[]> {
    const out = await git(["merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", release]).catch(
        (error: Error) => error.message, // exits non-zero when there are conflicts, still listing them
    );
    const files = [...new Set(out.trim().split("\n").slice(1).filter(Boolean))];
    const ours = new Set((await git(["ls-tree", "-r", "--name-only", "HEAD"])).split("\n"));
    return files.filter((file) => ours.has(file));
}

/** Looks for a newer Element, and works out whether it would get along with the features here. */
export async function checkForUpdate(): Promise<UpdateCheck> {
    const [{ tag: current }, latest] = await Promise.all([readBase(), latestTag()]);
    if (compareTags(latest, current) <= 0) return { current, latest: null, conflicts: [], notes: [] };

    const release = await importRelease(latest);
    const [files, registry, changelog] = await Promise.all([
        findConflicts(release),
        readRegistry(),
        git(["diff", "--unified=0", "upstream", release, "--", "CHANGELOG.md"]),
    ]);
    const touches = (file: string): string[] =>
        registry.entries
            .filter((entry) => entry.changes.some((change) => change.files.some((f) => f.path === file)))
            .map((entry) => entry.name);
    return {
        current,
        latest,
        conflicts: files.map((file) => ({ path: file, features: touches(file) })),
        notes: [...changelog.matchAll(/^\+[*-] (.+?)(?: \(\[#\d+\].*)?$/gm)].map((match) => match[1]).slice(0, 60),
    };
}

function installDependencies(): Promise<void> {
    return new Promise((resolve, reject) => {
        // pnpm is a .cmd on Windows, which needs a shell to run. The command line is fixed, so there is nothing to inject.
        const child = spawn("pnpm install --no-frozen-lockfile", {
            cwd: ROOT,
            shell: true,
            windowsHide: true,
            stdio: "ignore",
        });
        child.on("error", reject);
        child.on("close", (code) =>
            code === 0 ? resolve() : reject(new Error("Installing Element's dependencies failed.")),
        );
    });
}

/**
 * Merges a release into the checkout. `resolve` is called with any conflicting files, `finish` once dependencies are
 * in to check the result. If anything fails the merge is undone completely.
 */
export async function mergeRelease(
    tag: string,
    onStep: (step: string) => void,
    resolve: (conflicts: string[]) => Promise<void>,
    finish: () => Promise<void>,
): Promise<void> {
    onStep(`Fetching Element ${tag}`);
    const release = await importRelease(tag);
    try {
        await git(["merge", "--no-ff", "--no-commit", release]).catch(() => {}); // conflicts are handled below
        const deleted = await git(["diff", "--name-only", "--diff-filter=U"]);
        const ours = new Set((await git(["ls-tree", "-r", "--name-only", "HEAD"])).split("\n"));
        const unmerged = deleted.split("\n").filter(Boolean);
        const gone = unmerged.filter((file) => !ours.has(file));
        if (gone.length > 0) await git(["rm", "--quiet", "--force", "--", ...gone]);

        const conflicts = unmerged.filter((file) => ours.has(file));
        if (conflicts.length > 0) {
            await resolve(conflicts);
            for (const file of conflicts) {
                const text = await fs.readFile(path.join(ROOT, file), "utf8").catch(() => "");
                if (/^(<{7}|>{7}) /m.test(text)) throw new Error(`${file} still has merge conflicts.`);
            }
        }
        onStep("Installing dependencies");
        await installDependencies();
        await finish();
        await git(["add", "--all"]);
        await git(["commit", "--quiet", "-m", `Merge Element ${tag}`]);
        await git(["branch", "--force", "upstream", release]);
    } catch (error) {
        await git(["reset", "--hard", "--quiet", "HEAD"]);
        await installDependencies().catch(() => {});
        throw error;
    }
}
