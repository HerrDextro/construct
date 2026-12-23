// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SdkConfig, { type ConfigOptions } from "../../SdkConfig";
import { SettingLevel } from "../../settings/SettingLevel";
import SettingsStore from "../../settings/SettingsStore";
import { Themes } from "./store";
import { expandTheme, type Theme } from "./theme";

vi.mock("../../theme", async (original) => ({ ...(await original<object>()), setTheme: vi.fn(async () => {}) }));

const BUILT_IN: Theme = {
    name: "Built in",
    dark: true,
    background: "#202020",
    sidebar: "#101010",
    text: "#f0f0f0",
    accent: "#d97757",
};
const MINE: Theme = { ...BUILT_IN, name: "Mine", accent: "#00ff00" };

let stop: (() => void) | undefined;

/** A page that has just been opened. */
async function open(): Promise<Themes> {
    stop?.();
    SdkConfig.put({
        default_theme: "custom-Built in",
        setting_defaults: { custom_themes: [expandTheme(BUILT_IN)] },
    } as unknown as ConfigOptions);
    const themes = new Themes();
    stop = await themes.register();
    return themes;
}

const chosen = (): string => SettingsStore.getValue("theme");

describe("themes", () => {
    beforeEach(() => localStorage.clear());
    afterEach(async () => {
        stop?.();
        stop = undefined;
        await SettingsStore.setValue("theme", null, SettingLevel.DEVICE, null as unknown as string);
        SdkConfig.reset();
    });

    it("offers Element the user's themes next to the built-in ones, also after a restart", async () => {
        const first = await open();
        first.add(MINE);
        await expect.poll(chosen).toBe("custom-Mine");

        const second = await open();
        expect(SettingsStore.getValue("custom_themes").map(({ name }) => name)).toEqual(["Built in", "Mine"]);
        expect(second.current).toEqual(MINE);
    });

    it("numbers a name that is taken", async () => {
        const themes = await open();
        expect(themes.add(BUILT_IN).name).toBe("Built in 2");
        expect(themes.add(BUILT_IN).name).toBe("Built in 3");
    });

    it("keeps a theme in use when it is renamed, and goes back to a built-in one when it is deleted", async () => {
        const themes = await open();
        themes.add(MINE);
        themes.change("Mine", { ...MINE, name: "Renamed" });
        await expect.poll(chosen).toBe("custom-Renamed");
        themes.remove(themes.current!);
        await expect.poll(chosen).toBe("custom-Built in");
        expect(themes.getSnapshot().own).toEqual([]);
    });

    it("survives Element clearing everything when someone signs in", async () => {
        const themes = await open();
        themes.add(MINE);
        localStorage.clear();
        await SettingsStore.setValue("theme", null, SettingLevel.DEVICE, null as unknown as string);
        themes.save();
        await expect.poll(chosen).toBe("custom-Mine");
        expect((await open()).current).toEqual(MINE);
    });

    it("skips a saved theme that is damaged", async () => {
        localStorage.setItem(
            "construct_themes",
            JSON.stringify({ own: [{ name: "Broken" }, MINE], current: "custom-Broken" }),
        );
        const themes = await open();
        expect(themes.getSnapshot().own).toEqual([MINE]);
        expect(themes.current).toEqual(BUILT_IN);
    });
});
