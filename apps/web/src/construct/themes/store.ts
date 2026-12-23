/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";

import SdkConfig from "../../SdkConfig";
import dis from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type RecheckThemePayload } from "../../dispatcher/payloads/RecheckThemePayload";
import { SettingLevel } from "../../settings/SettingLevel";
import SettingsStore from "../../settings/SettingsStore";
import { setTheme } from "../../theme";
import { type ExpandedTheme, expandTheme, parseTheme, type Theme } from "./theme";

const STORAGE_KEY = "construct_themes";

export interface ThemesSnapshot {
    /** Themes that came with this build. */
    builtIn: readonly Theme[];
    /** The user's own, oldest first. */
    own: readonly Theme[];
    /** The id Element knows the current theme by: `custom-<name>`, or one of its own. */
    current: string;
}

const idOf = (theme: Theme): string => `custom-${theme.name}`;

/** The user's themes. They are kept on this device, and handed to Element as if they had come with the build. */
export class Themes {
    private snapshot: ThemesSnapshot = { builtIn: [], own: [], current: "" };
    private readonly listeners = new Set<() => void>();
    /** How many choices made here Element is still storing. */
    private choosing = 0;

    /**
     * Makes the user's themes known to Element. Has to run after the config is loaded and before a theme is used.
     * Returns a function that stops following Element's choice of theme.
     */
    public async register(): Promise<() => void> {
        const configured = (SdkConfig.get("setting_defaults")?.custom_themes ?? []) as readonly ExpandedTheme[];
        const builtIn = configured.flatMap(({ construct }) => (construct ? [construct] : []));
        const saved = this.load();
        this.snapshot = { builtIn, own: saved.own, current: "" };
        this.publish();
        this.snapshot = { ...this.snapshot, current: SettingsStore.getValue("theme") }; // which knows only published ones
        // Signing in and out clears the choice along with everything else that is stored.
        if (saved.current && saved.current !== this.snapshot.current) await this.choose(saved.current);
        // One that is gone, for example after going back to an older build.
        if (this.snapshot.current.startsWith("custom-") && !this.find(this.snapshot.current)) {
            await this.choose(builtIn[0] ? idOf(builtIn[0]) : "dark");
        }
        const watcher = SettingsStore.watchSetting("theme", null, () => this.noteChoice());
        return () => SettingsStore.unwatchSetting(watcher);
    }

    public getSnapshot = (): ThemesSnapshot => this.snapshot;

    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /** The theme in use, unless it is one of Element's. */
    public get current(): Theme | undefined {
        return this.find(this.snapshot.current);
    }

    public isOwn(theme: Theme): boolean {
        return this.snapshot.own.some(({ name }) => name === theme.name);
    }

    public use(theme: Theme): void {
        void this.choose(idOf(theme));
        dis.dispatch<RecheckThemePayload>({ action: Action.RecheckTheme, forceTheme: idOf(theme) });
    }

    /** Keeps a new theme and uses it. Its name gets a number if it is taken. Returns it as it was kept. */
    public add(theme: Theme): Theme {
        const added = { ...theme, name: this.freeName(theme.name) };
        this.set({ own: [...this.snapshot.own, added] });
        this.use(added);
        return added;
    }

    /** Replaces one of the user's themes, showing the difference at once if it is in use. */
    public change(name: string, theme: Theme): void {
        const wasCurrent = this.snapshot.current === `custom-${name}`;
        this.set({ own: this.snapshot.own.map((other) => (other.name === name ? theme : other)) });
        if (!wasCurrent) return;
        if (name !== theme.name) this.use(theme);
        // Element only looks again when the name changes.
        else void setTheme(idOf(theme)).catch((error) => logger.error("Could not apply the theme", error));
    }

    public remove(theme: Theme): void {
        const wasCurrent = this.snapshot.current === idOf(theme);
        if (wasCurrent) this.use(this.snapshot.builtIn[0]);
        this.set({ own: this.snapshot.own.filter(({ name }) => name !== theme.name) });
    }

    /** Whether a name is free, apart from the theme that has it now. */
    public isFree(name: string, except?: string): boolean {
        const taken = [...this.snapshot.builtIn, ...this.snapshot.own].map((theme) => theme.name.toLowerCase());
        return name.toLowerCase() === except?.toLowerCase() || !taken.includes(name.toLowerCase());
    }

    /** Writes the themes to storage. Needed after Element clears it, which it does on every login and logout. */
    public save(): void {
        this.write();
        const { current } = this.snapshot;
        if (SettingsStore.getValue("theme") !== current) void this.choose(current);
    }

    private freeName(wanted: string): string {
        const base = wanted.replace(/ \d+$/, "").slice(0, 36);
        let name = wanted;
        for (let i = 2; !this.isFree(name); i++) name = `${base} ${i}`;
        return name;
    }

    private find(id: string): Theme | undefined {
        return [...this.snapshot.builtIn, ...this.snapshot.own].find((theme) => idOf(theme) === id);
    }

    private async choose(id: string): Promise<void> {
        this.set({ current: id });
        this.choosing++;
        try {
            await SettingsStore.setValue("theme", null, SettingLevel.DEVICE, id);
        } catch (error) {
            logger.error("Could not remember the theme", error);
        } finally {
            this.choosing--;
        }
    }

    /** Follows a choice made in Element's own settings. */
    private noteChoice(): void {
        if (this.choosing > 0) return;
        const chosen = SettingsStore.getValue("theme");
        if (chosen !== this.snapshot.current) this.set({ current: chosen });
    }

    private set(change: Partial<ThemesSnapshot>): void {
        this.snapshot = { ...this.snapshot, ...change };
        if (change.own) this.publish();
        this.write();
        this.listeners.forEach((listener) => listener());
    }

    private write(): void {
        const { own, current } = this.snapshot;
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ own, current }));
    }

    private publish(): void {
        const custom_themes = [...this.snapshot.builtIn, ...this.snapshot.own].map(expandTheme);
        SdkConfig.add({ setting_defaults: { custom_themes } });
    }

    private load(): { own: Theme[]; current?: string } {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
            const own = (saved.own ?? []).flatMap((theme: unknown) => {
                try {
                    return [parseTheme(theme)];
                } catch (error) {
                    logger.warn("Skipped a saved theme", error);
                    return [];
                }
            });
            return { own, current: saved.current };
        } catch {
            return { own: [] };
        }
    }
}

export const themes = new Themes();
