/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
    areaPalette,
    contrast,
    expandTheme,
    findDuplicate,
    type Look,
    LOOKS,
    mix,
    parseTheme,
    type Theme,
    themeFromColour,
} from "./theme";

const THEME: Theme = {
    name: "Test",
    dark: true,
    background: "#202020",
    sidebar: "#101010",
    text: "#f0f0f0",
    accent: "#d97757",
};

describe("parseTheme", () => {
    it("keeps everything a theme can have, and nothing else", () => {
        const full: Theme = {
            ...THEME,
            author: "Someone",
            link: "#00aaff",
            mono: true,
            areas: { header: { background: "#333333" } },
            wallpaper: { image: "canyon", strength: 20 },
            overrides: { "--cpd-color-text-primary": "#ffffff", "--eventbubble-self-bg": "#123456" },
        };
        expect(parseTheme({ ...full, extra: "thing" })).toEqual(full);
    });

    it.each([
        ["a colour that is really CSS", { accent: "red; } body { display: none" }],
        ["CSS in an override", { overrides: { "--cpd-color-text-primary": "url(https://example.org)" } }],
        ["CSS in an override's name", { overrides: { "--cpd-color-x: red; } * { --y": "#ffffff" } }],
        ["CSS in the picture", { wallpaper: { image: 'x") , url("https://example.org', strength: 20 } }],
        ["an unknown area", { areas: { __proto__x: { text: "#ffffff" } } }],
        ["markup in the name", { name: "<b>hi</b>" }],
        ["no text colour", { text: undefined }],
    ])("refuses %s", (_, change) => {
        expect(() => parseTheme({ ...THEME, ...change })).toThrow();
    });
});

describe("expandTheme", () => {
    it("mixes greys from the background to the text", () => {
        const { compound } = expandTheme(THEME);
        expect(compound["--cpd-color-theme-bg"]).toBe(THEME.background);
        expect(compound["--cpd-color-gray-1400"]).toBe(THEME.text);
        expect(compound["--cpd-color-green-900"]).toBe(THEME.accent);
    });

    it("puts each exact colour in the half of Element's styles that knows it", () => {
        const overrides = { "--cpd-color-text-primary": "#abcdef", "--eventbubble-self-bg": "#123456" };
        const { compound, colors } = expandTheme({ ...THEME, overrides });
        expect(compound["--cpd-color-text-primary"]).toBe("#abcdef");
        expect(colors["eventbubble-self-bg"]).toBe("#123456");
    });

    it("leaves no other hue in a theme of one colour, except for errors", () => {
        const { compound } = expandTheme(themeFromColour("Green", "#00ff00", "black"));
        const others = Object.entries(compound).filter(([name, value]) => {
            const [r, g, b] = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
            return value.startsWith("#") && !name.includes("red") && (r > g || b > g);
        });
        expect(others).toEqual([]);
    });
});

describe("areaPalette", () => {
    it("is only there for areas that differ, and takes the rest from the theme", () => {
        const theme: Theme = { ...THEME, areas: { header: { background: "#334455" } } };
        expect(areaPalette(theme, "timeline")).toBeNull();
        expect(areaPalette(theme, "rooms")!.compound["--cpd-color-theme-bg"]).toBe(THEME.sidebar);
        const { compound } = areaPalette(theme, "header")!;
        expect(compound["--cpd-color-theme-bg"]).toBe("#334455");
        expect(compound["--cpd-color-gray-1400"]).toBe(THEME.text);
    });
});

describe("findDuplicate", () => {
    it("sees through small changes and new names, but not a different accent", () => {
        const near = { ...THEME, name: "Other", accent: "#d47455", background: "#222222" };
        expect(findDuplicate(near, [THEME])).toBe(THEME);
        expect(findDuplicate({ ...THEME, accent: "#5777d9" }, [THEME])).toBeUndefined();
    });
});

describe("themeFromColour", () => {
    const looks = Object.keys(LOOKS) as Look[];
    it.each(looks)("is readable in the %s look whatever the colour", (look) => {
        for (const colour of ["#000000", "#ffffff", "#0000ff", "#ffff00", "#808080", "#22c55e"]) {
            const { text, background, sidebar, accent } = themeFromColour("X", colour, look);
            expect(contrast(text, background)).toBeGreaterThan(4.5);
            expect(contrast(text, sidebar)).toBeGreaterThan(4.5);
            expect(contrast(accent, background)).toBeGreaterThan(4.4);
        }
    });

    it("mixes colours evenly", () => {
        expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    });
});
