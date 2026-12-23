/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { minify } from "rolldown/utils";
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

/** The oldest browser engine to build for. Both apps bring or update their own, so only Chromium matters. */
const CHROMIUM = "130";

const elementRequire = createRequire(path.join(root, "apps/web/package.json"));

/** Element's own babel settings, without translating what Chromium has understood for years. */
function babelOptions(): object {
    const { presets, plugins } = elementRequire("./babel.config.cjs") as { presets: unknown[]; plugins: unknown[] };
    const nameOf = (item: unknown): unknown => (Array.isArray(item) ? item[0] : item);
    const builtIn =
        /transform-(numeric-separator|object-rest-spread|optional-chaining|nullish-coalescing|logical-assignment|class-static-block)/;
    return {
        configFile: false,
        sourceMaps: false,
        cacheDirectory: true,
        presets: presets.map((preset) =>
            nameOf(preset) === "@babel/preset-env"
                ? ["@babel/preset-env", { targets: { chrome: CHROMIUM }, bugfixes: true, modules: false }]
                : preset,
        ),
        plugins: plugins.filter((plugin) => !builtIn.test(String(nameOf(plugin)))),
    };
}

/** Element's rules for source files, changed for building Construct. */
function adaptRules(rules: webpack.RuleSetRule[]): webpack.RuleSetRule[] {
    return rules
        .filter((rule) => !(Array.isArray(rule.use) && rule.use.includes("source-map-loader"))) // there are no source maps
        .map((rule) => (rule.loader === "babel-loader" ? { ...rule, options: babelOptions() } : rule));
}

/**
 * Makes the code smaller, which is also what makes the app start faster: the browser engine reads all of it on each
 * start, and keeps it in memory. This takes about a second for everything, unlike the minifier Element uses.
 */
function minifiers(): webpack.WebpackPluginInstance[] {
    const TerserPlugin = elementRequire("terser-webpack-plugin");
    return [
        new TerserPlugin({
            parallel: false, // it already uses all processors
            extractComments: false,
            exclude: ["jitsi_external_api.min.js", "widgets/element-call/"],
            minify: async (input: Record<string, string>) => {
                const [[name, code]] = Object.entries(input);
                const result = await minify(name, code, {
                    compress: { target: `chrome${CHROMIUM}` },
                    codegen: { legalComments: "none" },
                });
                if (result.errors.length > 0) throw new Error(`${name}: ${result.errors[0].message}`);
                return { code: result.code };
            },
        }),
    ];
}

/** What Element builds that Construct has no use for: a page that sends phones to the app store. */
function entriesToBuild(entry: webpack.Configuration["entry"]): webpack.Configuration["entry"] {
    const { mobileguide: _, ...entries } = entry as webpack.EntryObject;
    return entries;
}

/** Their plugins, without the ones that make that page and copy what only other devices ask a website for. */
function pluginsToUse(plugins: webpack.Configuration["plugins"] = []): webpack.Configuration["plugins"] {
    const CopyPlugin = elementRequire("copy-webpack-plugin");
    const unused = /apple-app-site-association|\.well-known|mobile_guide|decoder-ring/;
    // Some are left out by not being one.
    const nameOf = (plugin: unknown): string =>
        (plugin as { userOptions?: { filename?: string } } | undefined)?.userOptions?.filename ?? "";
    return plugins
        .filter((plugin) => !unused.test(nameOf(plugin)))
        .map((plugin) => {
            if (!(plugin instanceof CopyPlugin)) return plugin;
            const { patterns } = plugin as unknown as { patterns: (string | { from: string; to?: string })[] };
            const isUsed = (pattern: (typeof patterns)[number]): boolean =>
                !unused.test(typeof pattern === "string" ? pattern : `${pattern.from} ${pattern.to}`);
            return new CopyPlugin({ patterns: patterns.filter(isUsed) });
        });
}

/**
 * Element's own webpack config, tuned for one browser engine and for rebuilding often on one machine: a persistent
 * cache, no source maps, a fast minifier, and output into the directory the engine asks for rather than over the build
 * the running app is serving.
 */
export default (env: string, argv: Record<string, unknown>): webpack.Configuration => {
    const config = elementConfig(env, argv);
    const outputPath = process.env.CONSTRUCT_BUILD_DIR;
    if (!outputPath) throw new Error("CONSTRUCT_BUILD_DIR is not set: build with `pnpm construct build`");

    return {
        ...config,
        entry: entriesToBuild(config.entry),
        devtool: false,
        output: { ...config.output, path: outputPath },
        module: { ...config.module, rules: adaptRules(config.module?.rules as webpack.RuleSetRule[]) },
        resolve: {
            ...config.resolve,
            alias: {
                ...config.resolve?.alias,
                // Error reports and statistics for Element's makers. Construct sends neither, so they are never loaded.
                "@sentry/browser": false,
                "posthog-js": false,
            },
        },
        optimization: { ...config.optimization, minimize: true, minimizer: minifiers() },
        plugins: [...(pluginsToUse(config.plugins) ?? []), nameRelease(outputPath)],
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
