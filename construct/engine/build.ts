/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

import { ROOT, STATE_DIR } from "./git.ts";
import { readRecipes } from "./recipe-list.ts";
import { writeConfig } from "./themes.ts";

const WEB = path.join(ROOT, "apps/web");
const BUILDS = path.join(STATE_DIR, "builds");
const POINTER = path.join(STATE_DIR, "current.json");
const KEEP_BUILDS = 3;

/** A build or check that failed, carrying output worth showing to whoever has to fix it. */
export class StepError extends Error {
    public readonly output: string;

    public constructor(step: string, output: string) {
        super(`${step} failed`);
        this.output = output;
    }
}

// oxlint-disable-next-line no-control-regex -- matching terminal colour codes is the point
const ANSI = /\x1b\[[0-9;]*m/g;

/** Runs a Node script, rejecting with the end of its output if it fails. */
function runNode(step: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, args, { cwd, windowsHide: true, env: { ...process.env, ...env } });
        let output = "";
        const collect = (chunk: Buffer): void => {
            output += chunk.toString();
        };
        child.stdout.on("data", collect);
        child.stderr.on("data", collect);
        child.on("error", reject);
        child.on("close", (code) => {
            const text = output.replace(ANSI, "");
            if (code === 0) resolve(text);
            else reject(new StepError(step, text.slice(-8000)));
        });
    });
}

const nx = (targets: string): Promise<string> =>
    runNode(
        "Building the shared packages",
        [
            path.join(ROOT, "node_modules/nx/dist/bin/nx.js"),
            "run-many",
            "-t",
            targets,
            "-p",
            "element-web",
            "--output-style=static",
        ],
        ROOT,
        { NX_DAEMON: "false" },
    );

/** Rebuilds the workspace packages the web app consumes. Cached by nx, so cheap when they have not changed. */
export const buildPackages = (): Promise<string> => nx("lint:prepare");

const TSC = path.join(WEB, "node_modules/@typescript/native/bin/tsc");

/** Typechecks both halves of Construct: the client and this engine. */
export const typecheck = async (): Promise<void> => {
    await Promise.all([
        runNode("Typecheck", [TSC, "--noEmit"], WEB),
        runNode("Engine typecheck", [TSC, "-p", path.join(ROOT, "construct/tsconfig.json")], ROOT),
    ]);
};

/** Runs the tests of everything Construct adds. */
export const test = async (): Promise<void> => {
    await Promise.all([
        runNode("Tests", [path.join(WEB, "node_modules/vitest/vitest.mjs"), "run", "src/construct"], WEB),
        runNode("Engine tests", ["--test", path.join(ROOT, "construct/engine/*.test.ts")], ROOT),
    ]);
};

/** Runs one test file of the web app. */
export const testFile = async (file: string): Promise<void> => {
    await runNode("Test", [path.join(WEB, "node_modules/vitest/vitest.mjs"), "run", file], WEB);
};

/** Builds the web app into a directory of its own and returns that build's name. Does not make it current. */
export async function buildWeb(): Promise<string> {
    // Sortable, so the oldest builds are the first by name.
    const name = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const outputPath = path.join(BUILDS, name);
    try {
        await runNode(
            "Build",
            [
                path.join(WEB, "node_modules/webpack-cli/bin/cli.js"),
                "-c",
                path.join(ROOT, "construct/webpack.config.ts"),
                "--mode",
                "production",
            ],
            WEB,
            // CI_PACKAGE turns off minification: pointless for files read from disk, and most of the build time.
            { CONSTRUCT_BUILD_DIR: outputPath, CI_PACKAGE: "1" },
        );
        await writeConfig(outputPath);
        // For when the client cannot reach the newest list.
        await fs.writeFile(path.join(outputPath, "recipes.json"), JSON.stringify({ recipes: await readRecipes() }));
        await fs.cp(path.join(ROOT, "construct/assets"), path.join(outputPath, "construct"), { recursive: true });
    } catch (error) {
        await fs.rm(outputPath, { recursive: true, force: true });
        throw error;
    }
    return name;
}

async function readPointer(): Promise<string | null> {
    try {
        return JSON.parse(await fs.readFile(POINTER, "utf8")).build;
    } catch {
        return null; // nothing built yet
    }
}

/** The release of Construct that the current build was made from, if it says so. */
export async function builtRelease(): Promise<string | undefined> {
    const build = await readPointer();
    return build ? fs.readFile(path.join(BUILDS, build, "release.txt"), "utf8").catch(() => undefined) : undefined;
}

/** Points the shell at a build. It takes effect when the window next reloads. */
export async function activate(build: string): Promise<void> {
    const previous = await readPointer();
    await fs.writeFile(POINTER, JSON.stringify({ build, previous }));

    const builds = (await fs.readdir(BUILDS)).sort();
    const stale = builds.slice(0, -KEEP_BUILDS).filter((name) => name !== build && name !== previous);
    // Best effort: a build whose files are still open is removed next time.
    await Promise.allSettled(stale.map((name) => fs.rm(path.join(BUILDS, name), { recursive: true, force: true })));
}
