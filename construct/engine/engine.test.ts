/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";

import { type Theme } from "../../apps/web/src/construct/themes/theme.ts";
import { findProblems } from "./gallery.ts";
import { ROOT } from "./git.ts";
import { groupCommits, readTrailers } from "./registry.ts";
import { readThemes } from "./themes.ts";

type Commit = Parameters<typeof groupCommits>[0][number];

const commit = (sha: string, trailers: Commit["trailers"], body = ""): Commit => ({
    sha,
    date: "2026-12-23",
    subject: `commit ${sha}`,
    body,
    trailers,
    files: [{ path: "a.ts", added: 1, removed: 0 }],
});

void describe("groupCommits", () => {
    void it("collects a feature's commits and keeps untagged ones separate", () => {
        const entries = groupCommits([
            commit("1", { Feature: "x", Name: "X" }, "Does x.\n\nConstruct-Feature: x"),
            commit("2", {}),
            commit("3", { Feature: "x", Name: "Better X" }),
        ]);
        assert.deepEqual(
            entries.map(({ id, kind, name, summary, changes }) => [id, kind, name, summary, changes.length]),
            [
                ["x", "feature", "Better X", "Does x.", 2],
                ["2", "loose", "commit 2", "", 1],
            ],
        );
    });

    void it("tracks removing and restoring", () => {
        const added = commit("1", { Feature: "x", Name: "X" });
        const removed = commit("2", { Removes: "x" });
        assert.equal(groupCommits([added, removed])[0].state, "removed");
        assert.equal(groupCommits([added, removed, commit("3", { Restores: "x" })])[0].state, "active");
    });
});

void describe("readTrailers", () => {
    void it("finds them even when a tool signed the commit below them", () => {
        const body = "Does x.\n\nConstruct-Feature: x\nConstruct-Name: X\n\nCo-Authored-By: Someone <a@b.c>\n";
        assert.deepEqual(readTrailers(body), { Feature: "x", Name: "X" });
    });
});

void describe("gallery", () => {
    const theme = (id: string, change: Partial<Theme> = {}): Theme & { id: string } => ({
        id,
        name: id,
        dark: true,
        background: "#101010",
        sidebar: "#080808",
        text: "#f0f0f0",
        accent: "#30c060",
        ...change,
    });

    void it("accepts what is in it now", async () => {
        const [gallery, builtIn] = await Promise.all(
            ["gallery", "themes"].map((name) => readThemes(path.join(ROOT, "construct", name))),
        );
        assert.deepEqual(findProblems(gallery, builtIn), []);
    });

    void it("refuses copies, taken names and unreadable text", () => {
        const problems = findProblems(
            [
                theme("copy", { accent: "#32c062" }),
                theme("Original", { background: "#401020" }),
                theme("murky", { background: "#203040", text: "#405060" }),
            ],
            [theme("original")],
        );
        assert.equal(problems.length, 3);
        assert.match(problems[0], /copy\.json looks the same as "original"/);
        assert.match(problems[1], /already is a theme called/);
        assert.match(problems[2], /hard to read/);
    });
});
