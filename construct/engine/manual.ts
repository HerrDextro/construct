/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { ROOT } from "./git.ts";

const FEATURES = path.join(ROOT, "apps/web/src/construct/features");

const read = (file: string): string | undefined => {
    try {
        return readFileSync(file, "utf8").trim();
    } catch {
        return undefined;
    }
};

/** What a feature says about itself in its code, for one that came without a page of its own. */
function introduce(id: string): string | undefined {
    const code = read(path.join(FEATURES, id, "index.ts"));
    const [name, description] = ["name", "description"].map(
        (key) => code?.match(new RegExp(`\\b${key}:\\s*(["'\`])(.*?)\\1,?\\s*$`, "ms"))?.[2],
    );
    return name && description ? `## ${name}\n\n${description}` : undefined;
}

/**
 * How to use the client, for agents that answer questions about it. Each feature brings its own page, so that what this
 * says always fits the features this copy has, including ones the user made or removed.
 */
export function readManual(): string {
    const features = readdirSync(FEATURES, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(path.join(FEATURES, entry.name, "index.ts")))
        .map(({ name }) => read(path.join(FEATURES, name, "manual.md")) ?? introduce(name));
    return [read(path.join(ROOT, "construct/manual.md")), ...features].filter(Boolean).join("\n\n");
}
