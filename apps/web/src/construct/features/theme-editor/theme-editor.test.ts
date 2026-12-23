// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, describe, expect, it } from "vitest";

import { parseTheme, type Theme } from "../../themes/theme";
import { proposalUrl } from "./gallery";
import { inspect, pointAtSomething } from "./picker";

describe("picker", () => {
    afterEach(() => {
        document.head.innerHTML = "";
        document.body.innerHTML = "";
    });

    function draw(): HTMLElement {
        document.head.innerHTML = `<style>
            body { color: var(--timeline-text-color); background-color: rgb(1, 1, 1); }
            .tile { --tile-background: var(--cpd-color-bg-subtle-primary); }
            .line { background-color: rgb(2, 2, 2); }
            .tile .line { background: var(--tile-background, red); }
            .button { border-color: var(--cpd-color-border-focused); }
        </style>`;
        document.body.innerHTML = `<main class="tile"><div class="line"><b class="button">Hello</b></div></main>`;
        return document.querySelector("b")!;
    }

    it("follows inherited colours and in-between names to the ones a theme can set", () => {
        const { label, colours } = inspect(draw());
        expect(label).toBe("“Hello”");
        expect(new Map(colours.map(({ name, use }) => [name, use]))).toEqual(
            new Map([
                ["--timeline-text-color", "Text and icons"],
                ["--cpd-color-bg-subtle-primary", "Background"],
                ["--cpd-color-border-focused", "Border"],
            ]),
        );
    });

    it("leaves out colours of rules that lose, and the page as it was", () => {
        const button = draw();
        document.head.innerHTML += `<style>
            b { color: var(--cpd-color-text-primary); }
            main b.button { color: var(--timeline-text-color); }
        </style>`;
        document.body.setAttribute(
            "style",
            "--timeline-text-color: rgb(9, 9, 9); --cpd-color-text-primary: rgb(9, 9, 9);",
        );
        const before = document.body.outerHTML;
        const { colours } = inspect(button);
        expect(colours.filter(({ use }) => use === "Text and icons").map(({ name }) => name)).toEqual([
            "--timeline-text-color",
        ]);
        expect(document.body.outerHTML).toBe(before);
    });

    it("keeps the click from doing anything else, and leaves nothing behind", async () => {
        const button = draw();
        let clicked = false;
        button.addEventListener("click", () => (clicked = true));
        const pick = pointAtSomething(null, new AbortController().signal);
        button.click();
        expect((await pick)?.label).toBe("“Hello”");
        expect(clicked).toBe(false);
        button.click();
        expect(clicked).toBe(true);
        expect(document.querySelector(".mx_ConstructThemes_outline")).toBeNull();
    });
});

describe("proposalUrl", () => {
    it("fills in a file that the gallery accepts", () => {
        const theme: Theme = {
            name: "Été & más!",
            dark: true,
            background: "#202020",
            sidebar: "#101010",
            text: "#f0f0f0",
            accent: "#d97757",
        };
        const { searchParams } = new URL(proposalUrl(theme));
        expect(searchParams.get("filename")).toBe("ete-mas.json");
        expect(parseTheme(JSON.parse(searchParams.get("value")!))).toEqual(theme);
    });
});
