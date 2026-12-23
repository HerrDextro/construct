/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type webpack from "webpack";

import elementConfig from "../apps/web/webpack.config.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The newest release of Construct that this source has everything of, also while one is still being merged in. */
function newestRelease(): string {
    const releases = ["HEAD", "MERGE_HEAD"].flatMap((commit) => {
        try {
            const args = [
                "for-each-ref",
                `--merged=${commit}`,
                "--format=%(refname)",
                "refs/tags/v*",
                "refs/construct/v*",
            ];
            const refs = execFileSync("git", args, {
                cwd: root,
                encoding: "utf8",
                stdio: ["ignore", "pipe", "ignore"],
            });
            return [...refs.matchAll(/\/v(\d+\.\d+\.\d+)$/gm)].map((match) => match[1]);
        } catch {
            return []; // nothing is being merged
        }
    });
    return releases.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1) ?? "0.0.0";
}

/** Notes in the build what it was made from. The app won't use one that is older than itself. */
const nameRelease = (folder: string): webpack.WebpackPluginInstance => ({
    apply: (compiler) =>
        compiler.hooks.afterEmit.tap("Construct", () =>
            writeFileSync(path.join(folder, "release.txt"), newestRelease()),
        ),
});

/**
 * Element's own webpack config, tuned for rebuilding often on one machine: a persistent cache, no source maps, and
 * output into the directory the engine asks for rather than over the build the running app is serving.
 */
export default (env: string, argv: Record<string, unknown>): webpack.Configuration => {
    const config = elementConfig(env, argv);
    const outputPath = process.env.CONSTRUCT_BUILD_DIR;
    if (!outputPath) throw new Error("CONSTRUCT_BUILD_DIR is not set: build with `pnpm construct build`");

    return {
        ...config,
        devtool: false,
        output: { ...config.output, path: outputPath },
        plugins: [...(config.plugins ?? []), nameRelease(outputPath)],
        cache: {
            type: "filesystem",
            cacheDirectory: path.join(root, ".construct", "webpack-cache"),
            buildDependencies: {
                config: [fileURLToPath(import.meta.url), path.join(root, "apps/web/webpack.config.ts")],
            },
            maxMemoryGenerations: 1,
        },
    };
};
