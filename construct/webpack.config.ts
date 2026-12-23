/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import path from "node:path";
import { fileURLToPath } from "node:url";
import type webpack from "webpack";

import elementConfig from "../apps/web/webpack.config.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
