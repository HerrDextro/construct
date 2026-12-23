/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { ROOT } from "./git.ts";
import { readManual } from "./manual.ts";

const source = (file: string): string => readFileSync(path.join(ROOT, file), "utf8");
const every = (text: string, pattern: RegExp): string[] => {
    const found = [...text.matchAll(pattern)].map((match) => match[1]);
    assert.ok(found.length > 1, `${pattern} finds nothing any more`);
    return found;
};
const mentions = (names: string[]): void => {
    const missing = names.filter((name) => !readManual().includes(name));
    assert.deepEqual(missing, [], "construct/manual.md has to say how to use these");
};

// Without these, adding something and forgetting the manual would leave agents giving wrong directions.
void test("the manual knows every command", () => {
    mentions(every(source("apps/web/src/construct/commands.ts"), /command: "(\w+)"/g).map((name) => `/${name}`));
});

void test("the manual knows every tab behind the rabbit", () => {
    const tabs = source("apps/web/src/construct/ui/RegistryDialog.tsx").match(/const TABS[^{]*\{([^}]*)\}/)![1];
    mentions(every(tabs, /: "(\w+)"/g).map((name) => `Rabbit → **${name}**`));
});

void test("the manual knows every provider", () => {
    const providers: { name: string }[] = JSON.parse(source("construct/providers.json"));
    mentions(providers.map(({ name }) => name));
});

// Falls back on what the feature says about itself, so this only fails for one that has neither.
void test("the manual knows every feature", () => {
    const folder = "apps/web/src/construct/features";
    const ids = readdirSync(path.join(ROOT, folder), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    mentions(
        ids.map(
            ({ name }) =>
                source(`${folder}/${name}/index.ts`)
                    .match(/\bname: "(.+)"/)![1]
                    .split(" ")[0],
        ),
    );
});
