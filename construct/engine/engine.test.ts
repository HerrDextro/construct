/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { groupCommits, readTrailers } from "./registry.ts";
import { expandTheme, mix } from "./themes.ts";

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

void describe("themes", () => {
    void it("mixes colours", () => {
        assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
    });

    void it("rejects a colour it cannot read, naming the theme", () => {
        const theme = {
            name: "Bad",
            dark: true,
            background: "red",
            sidebar: "#000000",
            text: "#ffffff",
            accent: "#ff0000",
        };
        assert.throws(() => expandTheme(theme), /Theme "Bad": background/);
    });
});
