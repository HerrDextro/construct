// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { beforeEach, describe, expect, it, vi } from "vitest";

import { type Feature, Features } from "./features";

describe("Features", () => {
    const stop = vi.fn();
    const feature = (overrides: Partial<Feature> = {}): Feature => ({
        id: "example",
        name: "Example",
        description: "",
        start: vi.fn(() => stop),
        ...overrides,
    });

    beforeEach(() => {
        localStorage.clear();
        stop.mockClear();
    });

    it("starts features that are on by default and leaves the others off", () => {
        const features = new Features();
        features.start([feature(), feature({ id: "quiet", onByDefault: false })]);
        expect(features.isOn("example")).toBe(true);
        expect(features.isOn("quiet")).toBe(false);
    });

    it("stops a feature when it is switched off, and remembers that", () => {
        const features = new Features();
        features.start([feature()]);
        features.setOn("example", false);
        expect(stop).toHaveBeenCalledOnce();

        const afterReload = new Features();
        afterReload.start([feature()]);
        expect(afterReload.isOn("example")).toBe(false);
    });

    it("keeps choices when Element clears storage on login", () => {
        const features = new Features();
        features.start([feature()]);
        features.setOn("example", false);
        localStorage.clear();
        features.save();

        const afterReload = new Features();
        afterReload.start([feature()]);
        expect(afterReload.isOn("example")).toBe(false);
    });

    it("starts the rest when one feature is broken", () => {
        const broken = feature({
            id: "broken",
            start: () => {
                throw new Error("no");
            },
        });
        const features = new Features();
        features.start([broken, feature()]);
        expect(features.isOn("broken")).toBe(false);
        expect(features.isOn("example")).toBe(true);
    });
});
