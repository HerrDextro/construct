/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fs from "node:fs/promises";
import path from "node:path";

import { ROOT } from "./git.ts";

/** A theme as written in construct/themes: a handful of colours, from which every other shade is mixed. */
export interface ThemeFile {
    name: string;
    dark: boolean;
    background: string;
    sidebar: string;
    text: string;
    accent: string;
    /** Exact values for individual design tokens. */
    overrides?: Record<string, string>;
}

const THEMES_DIR = path.join(ROOT, "construct/themes");

/** How far each of Element's grey steps (100 to 1400) lies between background and text in its own themes. */
const GREY_STEPS = {
    dark: [0.02, 0.035, 0.055, 0.1, 0.155, 0.2, 0.275, 0.41, 0.54, 0.61, 0.69, 0.8, 0.93, 1],
    light: [0.01, 0.025, 0.055, 0.11, 0.185, 0.255, 0.36, 0.52, 0.645, 0.71, 0.77, 0.845, 0.93, 1],
};
/** Accent steps 100 to 900 run from the background to the accent itself, 1000 to 1400 from there to the text. */
const ACCENT_STEPS = [0.05, 0.09, 0.14, 0.2, 0.3, 0.4, 0.55, 0.78, 1];
const ACCENT_TEXT_STEPS = [0.12, 0.25, 0.45, 0.7, 0.85];

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Mixes two #rrggbb colours: 0 is all `from`, 1 all `to`. */
export function mix(from: string, to: string, amount: number): string {
    const target = channels(to);
    const mixed = channels(from).map((value, i) => Math.round(value + (target[i] - value) * amount));
    return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

const fade = (hex: string, alpha: number): string => `rgba(${channels(hex).join(", ")}, ${alpha})`;

/** Expands a theme file into the format Element reads from `custom_themes`. */
export function expandTheme(theme: ThemeFile): object {
    for (const key of ["background", "sidebar", "text", "accent"] as const) {
        if (!/^#[0-9a-f]{6}$/i.test(theme[key]))
            throw new Error(`Theme "${theme.name}": ${key} must look like #1a2b3c`);
    }
    const { background, sidebar, text, accent } = theme;
    const tokens: Record<string, string> = { "--cpd-color-theme-bg": background };

    GREY_STEPS[theme.dark ? "dark" : "light"].forEach((amount, i) => {
        tokens[`--cpd-color-gray-${(i + 1) * 100}`] = mix(background, text, amount);
        tokens[`--cpd-color-alpha-gray-${(i + 1) * 100}`] = fade(text, amount);
    });
    // Element's accent is its green scale.
    ACCENT_STEPS.forEach((amount, i) => {
        tokens[`--cpd-color-green-${(i + 1) * 100}`] = mix(background, accent, amount);
        tokens[`--cpd-color-alpha-green-${(i + 1) * 100}`] = fade(accent, amount);
    });
    ACCENT_TEXT_STEPS.forEach((amount, i) => {
        tokens[`--cpd-color-green-${1000 + i * 100}`] = mix(accent, text, amount);
    });
    // Success shares that scale, but should still look like success when the accent is orange or red.
    Object.assign(tokens, {
        "--cpd-color-text-success-primary": "var(--cpd-color-lime-900)",
        "--cpd-color-icon-success-primary": "var(--cpd-color-lime-900)",
        "--cpd-color-border-success-primary": "var(--cpd-color-lime-900)",
        "--cpd-color-border-success-subtle": "var(--cpd-color-lime-500)",
        "--cpd-color-bg-success-subtle": "var(--cpd-color-lime-200)",
    });

    const raised = mix(background, text, theme.dark ? 0.055 : 0.04);
    return {
        name: theme.name,
        is_dark: theme.dark,
        // The older half of Element's styles, which predate the design tokens.
        colors: {
            "accent-color": accent,
            "primary-color": accent,
            "warning-color": theme.dark ? "#ff6b61" : "#c0332b",
            "sidebar-color": sidebar,
            "roomlist-background-color": sidebar,
            "roomlist-text-color": text,
            "roomlist-text-secondary-color": mix(background, text, 0.62),
            "roomlist-highlights-color": raised,
            "roomlist-separator-color": mix(background, text, 0.12),
            "timeline-background-color": background,
            "timeline-text-color": text,
            "timeline-text-secondary-color": mix(background, text, 0.62),
            "timeline-highlights-color": raised,
            "secondary-hairline-color": mix(background, text, 0.12),
            "reaction-row-button-selected-bg-color": mix(background, accent, 0.3),
            "menu-selected-color": raised,
            "eventbubble-self-bg": mix(background, accent, 0.18),
            "eventbubble-others-bg": raised,
            "eventbubble-bg-hover": mix(background, text, 0.09),
        },
        compound: { ...tokens, ...theme.overrides },
    };
}

/** Writes the config the client loads: construct/config.json with every theme file added. */
export async function writeConfig(outputPath: string): Promise<void> {
    const config = JSON.parse(await fs.readFile(path.join(ROOT, "construct/config.json"), "utf8"));
    const files = (await fs.readdir(THEMES_DIR)).filter((name) => name.endsWith(".json")).sort();
    const themes = await Promise.all(
        files.map(async (name) => JSON.parse(await fs.readFile(path.join(THEMES_DIR, name), "utf8")) as ThemeFile),
    );
    config.setting_defaults = { ...config.setting_defaults, custom_themes: themes.map(expandTheme) };
    await fs.writeFile(path.join(outputPath, "config.json"), JSON.stringify(config));
}
