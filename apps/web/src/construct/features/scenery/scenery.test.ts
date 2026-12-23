// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { feature } from "./index";

const SPLASH = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../../../../../construct/assets/splash.js"),
    "utf8",
);
const cover = (): HTMLElement | null => document.getElementById("mx_ConstructSplash");
const app = (): HTMLElement => document.getElementById("matrixchat")!;

/** Loads the page as far as the start-up script. */
function openPage(): void {
    document.body.innerHTML = `<div id="matrixchat"></div>`;
    vi.spyOn(document, "currentScript", "get").mockReturnValue({ dataset: { pictures: "a.jpg" } } as never);
    // oxlint-disable-next-line typescript/no-implied-eval -- it is a plain script, so this is how a page runs it
    new Function(SPLASH)();
}

describe("scenery", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        localStorage.clear();
        document.documentElement.removeAttribute("style");
        document.body.innerHTML = "";
    });

    it("covers starting up until there is something to see", async () => {
        openPage();
        app().innerHTML = `<div class="mx_MatrixChat_splash"></div>`;
        await vi.advanceTimersByTimeAsync(3000);
        expect(cover()).not.toBeNull();
        app().innerHTML = `<div class="mx_MatrixChat"></div>`;
        await vi.advanceTimersByTimeAsync(1000);
        expect(cover()).toBeNull();
    });

    it("gives way if the app never starts", async () => {
        openPage();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(cover()).toBeNull();
    });

    it("shows nothing when it is switched off", () => {
        localStorage.setItem("construct_features", JSON.stringify({ scenery: false }));
        openPage();
        expect(cover()).toBeNull();
    });

    it("keeps the picture from starting up for the home screen, and cleans up after itself", () => {
        openPage();
        const { style, classList } = document.documentElement;
        const stop = feature.start();
        expect(style.getPropertyValue("--construct-scenery")).toContain("a.jpg");
        expect(classList).toContain("mx_ConstructScenery");
        stop();
        expect(style.getPropertyValue("--construct-scenery")).toBe("");
        expect(classList).not.toContain("mx_ConstructScenery");
    });
});
