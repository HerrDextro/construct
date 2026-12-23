/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import SdkConfig from "../../SdkConfig";
import { AREAS, areaPalette, type Area, type ExpandedTheme, type Theme } from "./theme";

/** What each area is in Element's page. */
export const AREA_SELECTORS: Record<Area, string> = {
    spaces: ".mx_SpacePanel",
    rooms: ".mx_LeftPanel",
    header: ".mx_RoomHeader",
    timeline: ".mx_RoomView_timeline",
    composer: ".mx_MessageComposer",
    details: ".mx_RightPanel",
    menus: ".mx_Dialog, .mx_ContextualMenu, [role='menu'], [role='listbox']",
};

const STYLE_ID = "mx_ConstructThemeAreas";

/** The pictures that came with this build, by the name themes use for them. */
export function pictures(): Map<string, string> {
    const urls = SdkConfig.getObject("branding")?.get("welcome_background_url") ?? [];
    return new Map(
        [urls].flat().map((url) => [
            url
                .split("/")
                .pop()!
                .replace(/\.\w+$/, ""),
            url,
        ]),
    );
}

let declarations: string | undefined;

/**
 * Element's own definitions of its colours in terms of basic ones, such as "primary text is grey 1400". The browser works
 * those out once for the whole page, so an area with different basic colours has to state them again. They are read
 * from the page's styles so that they are always those of this version of Element.
 */
function semanticTokens(): string {
    if (declarations !== undefined) return declarations;
    const found: string[] = [];
    const visit = (rules: CSSRuleList): void => {
        for (const rule of rules) {
            if (rule instanceof CSSStyleRule) {
                if (!rule.selectorText.includes(`[class*="cpd-theme-"]`)) continue;
                for (const name of rule.style) {
                    if (name.startsWith("--cpd-color-")) found.push(`${name}: ${rule.style.getPropertyValue(name)};`);
                }
            } else if ("cssRules" in rule) visit(rule.cssRules as CSSRuleList);
        }
    };
    for (const sheet of document.styleSheets) {
        const owner = sheet.ownerNode;
        if (owner instanceof HTMLElement && (owner.dataset.mxCustomTheme || owner.id === STYLE_ID)) continue;
        try {
            visit(sheet.cssRules);
        } catch {
            // styles from another site can't be read, and are not Element's
        }
    }
    if (found.length > 0) declarations = found.join(" ");
    return declarations ?? "";
}

/** The names of all of Element's colours that say what they are for. */
export const tokenNames = (): string[] => [
    ...new Set(
        [...semanticTokens().matchAll(/(--cpd-color-(?:text|bg|icon|border|separator)-[a-z0-9-]+):/g)].map((m) => m[1]),
    ),
];

/** The older colours, with the see-through variants Element makes of them. */
function olderColours(colors: Record<string, string>): string {
    return Object.entries(colors)
        .map(
            ([name, hex]) =>
                `--${name}: ${hex}; --${name}-0pct: ${hex}00; --${name}-15pct: ${hex}26; --${name}-50pct: ${hex}80;`,
        )
        .join(" ");
}

function areaRule(theme: Theme, area: Area): string {
    const palette = areaPalette(theme, area);
    if (!palette) return "";
    const tokens = Object.entries(palette.compound)
        .map(([name, value]) => `${name}: ${value};`)
        .join(" ");
    return `${AREA_SELECTORS[area]} {
        ${semanticTokens()} ${tokens} ${olderColours(palette.colors)}
        color: var(--cpd-color-text-primary);
        background-color: var(--cpd-color-theme-bg);
    }`;
}

/** Colours Element has written into its styles instead of giving them a name. */
function unnamedRules(theme: Theme): string {
    const code = ".mx_EventTile_content .markdown-body code:not(pre *) { background-color: var(--system); }";
    // Mentions of the user look like errors, which is the one other colour a theme of one colour has.
    return theme.mono ? `${code} .mx_Pill { --cpd-color-bg-critical-primary: ${theme.accent}; }` : code;
}

function wallpaperRule(theme: Theme): string {
    const url = theme.wallpaper && pictures().get(theme.wallpaper.image);
    if (!url) return "";
    const veil = `color-mix(in srgb, var(--cpd-color-theme-bg) ${100 - theme.wallpaper!.strength}%, transparent)`;
    return `${AREA_SELECTORS.timeline} {
        background-image: linear-gradient(${veil}), url("${url}");
        background-position: center;
        background-size: cover;
    }`;
}

/** Applies what a theme sets for single areas. Called by Element once any theme is in place, its own included. */
export function applyAreas(theme?: object): void {
    document.getElementById(STYLE_ID)?.remove();
    const source = (theme as Partial<ExpandedTheme>)?.construct;
    if (!source) return;
    const areas = (Object.keys(AREAS) as Area[]).map((area) => areaRule(source, area));
    const css = [...areas, wallpaperRule(source), unnamedRules(source)].join("\n");
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
}
