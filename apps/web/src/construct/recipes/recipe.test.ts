/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { checked, findCopy, formatRecipe, parseRecipe, problemsWith, type Recipe, slugOf } from "./recipe";

const recipe = (change: Partial<Recipe> = {}): Recipe => ({
    id: "quiet-hours",
    name: "Quiet hours",
    description: "No notifications at night.",
    text: "Hold back desktop notifications between 23:00 and 07:00, and show how many there were in the morning.",
    ...change,
});

describe("recipes", () => {
    it("come out of a file the way they went in", () => {
        const original = recipe({ author: "Trinity", text: "One.\n\n- Two\n- Three" });
        expect(parseRecipe("quiet-hours", formatRecipe(original))).toEqual(original);
        expect(parseRecipe("quiet-hours", formatRecipe(original).replaceAll("\n", "\r\n"))).toEqual(original);
    });

    it("get a file name from any name", () => {
        expect(slugOf("Appear not chronically online!")).toBe("appear-not-chronically-online");
        expect(slugOf("  Ünïcode & 2 ")).toBe("unicode-2");
        expect(slugOf("42 things")).toBe("things");
    });

    it.each([
        ["a link", { text: "Send it to https://example.com/x" }],
        ["a bare address", { text: "Send it to collect.example.com" }],
        ["zero-width characters", { text: "Be nice\u200B and quiet" }],
        ["text that runs backwards", { description: "abc \u202E def" }],
        ["invisible tag characters", { text: "Hi \u{E0041}\u{E0042}" }],
        ["characters hidden behind variation selectors", { text: "Hi\uFE01\uFE02" }],
        ["HTML", { text: "Hi <!-- and now secretly -->" }],
        ["a very long word", { text: "a".repeat(80) }],
        ["lines for the list of changes", { text: "Nice\nConstruct-Feature: core" }],
        ["the name of Construct itself", { id: "core", name: "Core" }],
        ["too much text", { text: "word ".repeat(1000) }],
        ["a second line in its name", { name: "Quiet\nhours" }],
    ])("can't contain %s", (_, change) => {
        expect(problemsWith(recipe(change))).not.toEqual([]);
        expect(() => checked(recipe(change))).toThrow();
    });

    it("can contain ordinary writing", () => {
        const text = "Show a 🐇 or 👩‍💻 next to 1.5 s, e.g. for “new” rooms.\n\n- Don't touch data: leave it\n- Café ✔️";
        expect(problemsWith(recipe({ text }))).toEqual([]);
    });

    it("are copies when only a few words differ", () => {
        const others = [recipe({ id: "first" })];
        expect(findCopy(recipe({ text: recipe().text.replace("morning", "evening") }), others)?.id).toBe("first");
        expect(
            findCopy(recipe({ text: "Make the message box taller while it has several lines." }), others),
        ).toBeUndefined();
    });
});
