/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The checkout this engine belongs to. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Working state that is never committed: builds, caches, job history. */
export const STATE_DIR = path.join(ROOT, ".construct");

/** Runs git in the checkout and returns its stdout. Rejects with git's own message on failure. */
export function git(args: string[], input?: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = execFile(
            "git",
            args,
            { cwd: ROOT, maxBuffer: 256 * 1024 * 1024, windowsHide: true },
            (error, stdout, stderr) => {
                if (error) reject(new Error(stderr.trim() || stdout.trim() || error.message));
                else resolve(stdout);
            },
        );
        if (input !== undefined) child.stdin?.end(input);
    });
}

/** Paths with uncommitted changes, including new files. */
export async function dirtyFiles(): Promise<string[]> {
    const out = await git(["status", "--porcelain", "--untracked-files=all", "-z"]);
    return out
        .split("\0")
        .filter((entry) => /^[ MADRCU?!]{2} /.test(entry))
        .map((entry) => entry.slice(3));
}

/** Throws unless the checkout is clean, so that work in progress elsewhere never ends up in a feature's commit. */
export async function requireClean(): Promise<void> {
    const dirty = await dirtyFiles();
    if (dirty.length === 0) return;
    const listed = dirty.slice(0, 5).join(", ") + (dirty.length > 5 ? ` and ${dirty.length - 5} more` : "");
    throw new Error(`There are uncommitted changes in the Construct folder (${listed}). Commit or discard them first.`);
}
