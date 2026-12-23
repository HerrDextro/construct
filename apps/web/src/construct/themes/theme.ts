/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * What a theme is and how it becomes every colour in the client. Used by the client, by the build and by the check on
 * themes people send in, so it must not import anything or touch the page.
 */

/** The parts of the window that can have colours of their own. */
export const AREAS = {
    spaces: "Spaces bar",
    rooms: "Room list",
    header: "Room header",
    timeline: "Messages",
    composer: "Message box",
    details: "Right panel",
    menus: "Menus and dialogs",
} as const;
export type Area = keyof typeof AREAS;

export interface AreaColours {
    background?: string;
    text?: string;
    accent?: string;
}

/** A theme as people write and share it. Every colour is #rrggbb; those left out are mixed from the first four. */
export interface Theme {
    name: string;
    author?: string;
    dark: boolean;
    background: string;
    sidebar: string;
    text: string;
    accent: string;
    /** Links. The accent unless set. */
    link?: string;
    /** Errors and destructive buttons. Red unless set. */
    danger?: string;
    /** Whether names, links and placeholder pictures come in shades of the accent instead of many colours. */
    mono?: boolean;
    areas?: Partial<Record<Area, AreaColours>>;
    /** A picture from construct/assets/backgrounds behind the messages, and how clearly it shows, from 1 to 100. */
    wallpaper?: { image: string; strength: number };
    /** Exact values for single colours: Element's design tokens, or one of OLDER_COLOURS. */
    overrides?: Record<string, string>;
}

/** Colours from before Element had design tokens that are still worth setting. */
export const OLDER_COLOURS: Record<string, string> = {
    "--timeline-text-color": "Message text",
    "--timeline-background-color": "Behind everything",
    "--primary-color": "Links in messages",
    "--accent-color": "Accent in older parts",
    "--eventbubble-self-bg": "Your bubbles",
    "--eventbubble-others-bg": "Other people's bubbles",
    "--eventbubble-bg-hover": "Bubble under the pointer",
    "--timeline-highlights-color": "Highlighted message",
    "--reaction-row-button-selected-bg-color": "Reaction you gave",
    "--menu-selected-color": "Selected menu item",
};

// ---------------------------------------------------------------------------------------------------------------------
// Colour arithmetic

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Mixes two #rrggbb colours: 0 is all `from`, 1 all `to`. */
export function mix(from: string, to: string, amount: number): string {
    const target = channels(to);
    const mixed = channels(from).map((value, i) => Math.round(value + (target[i] - value) * amount));
    return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

const fade = (hex: string, alpha: number): string => `rgba(${channels(hex).join(", ")}, ${alpha})`;

const linear = (hex: string): number[] =>
    channels(hex).map((value) => (value <= 10 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4));

const luminance = (hex: string): number => {
    const [r, g, b] = linear(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** How well one colour reads on another, from 1 (not at all) to 21. Text needs about 4.5. */
export function contrast(a: string, b: string): number {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
}

/** The colour itself, or as little of `towards` mixed in as it takes to read well on the background. */
function readable(colour: string, background: string, towards: string): string {
    for (let amount = 0; amount < 1; amount += 0.05) {
        const mixed = mix(colour, towards, amount);
        if (contrast(mixed, background) >= 4.5) return mixed;
    }
    return towards;
}

/** OKLab coordinates, in which distance matches how different two colours look. */
function oklab(hex: string): number[] {
    const [r, g, b] = linear(hex);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

// ---------------------------------------------------------------------------------------------------------------------
// Expanding

/** How far each of Element's grey steps (100 to 1400) lies between background and text in its own themes. */
const GREY_STEPS = {
    dark: [0.02, 0.035, 0.055, 0.1, 0.155, 0.2, 0.275, 0.41, 0.54, 0.61, 0.69, 0.8, 0.93, 1],
    light: [0.01, 0.025, 0.055, 0.11, 0.185, 0.255, 0.36, 0.52, 0.645, 0.71, 0.77, 0.845, 0.93, 1],
};
/** Steps 100 to 900 of a colour run from the background to the colour itself, 1000 to 1400 from there to the text. */
const COLOUR_STEPS = [0.05, 0.09, 0.14, 0.2, 0.3, 0.4, 0.55, 0.78, 1];
const COLOUR_TEXT_STEPS = [0.12, 0.25, 0.45, 0.7, 0.85];

type Core = Pick<Theme, "dark" | "background" | "sidebar" | "text" | "accent" | "link" | "danger" | "mono">;

/** Every colour of a theme or an area, as CSS custom properties. */
interface Palette {
    /** Element's design tokens. */
    compound: Record<string, string>;
    /** The older half of Element's styles, which predate the tokens. Names go without the leading dashes. */
    colors: Record<string, string>;
}

function scale(name: string, colour: string, { background, text }: Core): Record<string, string> {
    const tokens: Record<string, string> = {};
    COLOUR_STEPS.forEach((amount, i) => {
        tokens[`--cpd-color-${name}-${(i + 1) * 100}`] = mix(background, colour, amount);
        tokens[`--cpd-color-alpha-${name}-${(i + 1) * 100}`] = fade(colour, amount);
    });
    COLOUR_TEXT_STEPS.forEach((amount, i) => {
        tokens[`--cpd-color-${name}-${1000 + i * 100}`] = mix(colour, text, amount);
    });
    return tokens;
}

function monoTokens({ background, text, accent }: Core): Record<string, string> {
    const tokens: Record<string, string> = {};
    for (let i = 1; i <= 6; i++) {
        tokens[`--cpd-color-text-decorative-${i}`] = mix(accent, text, (i - 1) * 0.12);
        tokens[`--cpd-color-bg-decorative-${i}`] = mix(background, accent, 0.14 + i * 0.05);
    }
    return tokens;
}

function palette(core: Core, overrides: Theme["overrides"] = {}): Palette {
    const { dark, background, sidebar, text, accent, mono } = core;
    const danger = core.danger ?? (dark ? "#ff6b61" : "#c0332b");
    const link = core.link ?? accent;
    const raised = mix(background, text, dark ? 0.055 : 0.04);
    const faint = mix(background, text, 0.12);
    const muted = mix(background, text, 0.62);

    const compound: Record<string, string> = { "--cpd-color-theme-bg": background };
    GREY_STEPS[dark ? "dark" : "light"].forEach((amount, i) => {
        compound[`--cpd-color-gray-${(i + 1) * 100}`] = mix(background, text, amount);
        compound[`--cpd-color-alpha-gray-${(i + 1) * 100}`] = fade(text, amount);
    });
    Object.assign(
        compound,
        scale("green", accent, core), // Element's accent is its green scale
        core.danger && scale("red", danger, core),
        mono && { ...scale("blue", accent, core), ...monoTokens(core) },
        // Success shares the green scale, but should still look like success when the accent is orange or red.
        !mono && {
            "--cpd-color-text-success-primary": "var(--cpd-color-lime-900)",
            "--cpd-color-icon-success-primary": "var(--cpd-color-lime-900)",
            "--cpd-color-border-success-primary": "var(--cpd-color-lime-900)",
            "--cpd-color-border-success-subtle": "var(--cpd-color-lime-500)",
            "--cpd-color-bg-success-subtle": "var(--cpd-color-lime-200)",
        },
        { "--cpd-color-text-link-external": link },
    );
    const colors: Record<string, string> = {
        "accent-color": accent,
        "primary-color": link, // only links still use it
        "links": link,
        "primary-content": text,
        "secondary-content": mix(background, text, 0.77),
        "tertiary-content": muted,
        "quaternary-content": mix(background, text, 0.36),
        "quinary-content": mix(background, text, 0.2),
        "system": mix(background, text, 0.09),
        "warning-color": danger,
        "sidebar-color": sidebar,
        "roomlist-background-color": sidebar,
        "roomlist-text-color": text,
        "roomlist-text-secondary-color": muted,
        "roomlist-highlights-color": raised,
        "roomlist-separator-color": faint,
        "timeline-background-color": background,
        "timeline-text-color": text,
        "timeline-text-secondary-color": muted,
        "timeline-highlights-color": raised,
        "secondary-hairline-color": faint,
        "reaction-row-button-selected-bg-color": mix(background, accent, 0.3),
        "menu-selected-color": raised,
        "eventbubble-self-bg": mix(background, accent, 0.18),
        "eventbubble-others-bg": raised,
        "eventbubble-bg-hover": mix(background, text, 0.09),
    };
    for (const [name, value] of Object.entries(overrides)) {
        if (name in OLDER_COLOURS) colors[name.slice(2)] = value;
        else compound[name] = value;
    }
    return { compound, colors };
}

/** What an area looks like, with everything it does not set taken from the theme. */
export function areaColours(theme: Theme, area: Area): Required<AreaColours> {
    const base = area === "spaces" || area === "rooms" ? theme.sidebar : theme.background;
    return { background: base, text: theme.text, accent: theme.accent, ...theme.areas?.[area] };
}

/** The colours of an area, or null if it just follows the theme. */
export function areaPalette(theme: Theme, area: Area): Palette | null {
    const colours = areaColours(theme, area);
    // Side panels differ even without colours of their own: Element's new design gives them the page's background.
    if (!theme.areas?.[area] && colours.background === theme.background) return null;
    return palette({ ...theme, ...colours, sidebar: colours.background }, theme.overrides);
}

/** What Element reads from `custom_themes`, with the theme it was made from attached. */
export interface ExpandedTheme extends Palette {
    name: string;
    is_dark: boolean;
    construct: Theme;
}

export function expandTheme(theme: Theme): ExpandedTheme {
    return { name: theme.name, is_dark: theme.dark, ...palette(theme, theme.overrides), construct: theme };
}

// ---------------------------------------------------------------------------------------------------------------------
// Checking themes from elsewhere

const HEX = /^#[0-9a-f]{6}$/i;
const TOKEN = /^--cpd-color-[a-z0-9-]{1,60}$/;
const CORE_COLOURS = ["background", "sidebar", "text", "accent"] as const;

/**
 * Checks something that claims to be a theme and returns a copy with only the known parts. A theme ends up in the
 * page's styles, so nothing but plain colours may get through. Throws an error that says what is wrong.
 */
export function parseTheme(input: unknown): Theme {
    if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("This is not a theme.");
    const given = input as Record<string, unknown>;

    const label = (value: unknown, what: string): string => {
        const text = typeof value === "string" ? value.trim() : "";
        if (!/^[\p{L}\p{N}][\p{L}\p{N} '&.,!+()-]{0,39}$/u.test(text)) {
            throw new Error(`${what} has to be 1 to 40 letters, numbers, spaces or simple punctuation.`);
        }
        return text;
    };
    const colour = (value: unknown, what: string): string => {
        if (typeof value !== "string" || !HEX.test(value)) throw new Error(`${what} has to look like #1a2b3c.`);
        return value.toLowerCase();
    };
    const record = (value: unknown, what: string): [string, unknown][] => {
        if (typeof value !== "object" || value === null || Array.isArray(value))
            throw new Error(`${what} is not valid.`);
        return Object.entries(value);
    };

    const theme: Theme = {
        name: label(given.name, "The name"),
        dark: given.dark === true,
        background: "",
        sidebar: "",
        text: "",
        accent: "",
    };
    for (const key of CORE_COLOURS) theme[key] = colour(given[key], `"${key}"`);
    if (given.author !== undefined) theme.author = label(given.author, "The author");
    if (given.link !== undefined) theme.link = colour(given.link, `"link"`);
    if (given.danger !== undefined) theme.danger = colour(given.danger, `"danger"`);
    if (given.mono === true) theme.mono = true;
    if (given.areas !== undefined) {
        for (const [area, colours] of record(given.areas, `"areas"`)) {
            if (!Object.hasOwn(AREAS, area)) throw new Error(`There is no area "${area}".`);
            const own: AreaColours = {};
            for (const [key, value] of record(colours, `"${area}"`)) {
                if (key !== "background" && key !== "text" && key !== "accent") {
                    throw new Error(`"${area}" can't have "${key}".`);
                }
                own[key] = colour(value, `"${key}" of "${area}"`);
            }
            if (Object.keys(own).length > 0) (theme.areas ??= {})[area as Area] = own;
        }
    }
    if (given.wallpaper !== undefined) {
        const { image, strength } = Object.fromEntries(record(given.wallpaper, `"wallpaper"`));
        if (typeof image !== "string" || !/^[a-z0-9-]{1,40}$/.test(image)) throw new Error("The picture is not valid.");
        const clear = Math.round(Number(strength));
        if (!(clear >= 1 && clear <= 100)) throw new Error("The picture's strength has to be between 1 and 100.");
        theme.wallpaper = { image, strength: clear };
    }
    if (given.overrides !== undefined) {
        for (const [name, value] of record(given.overrides, `"overrides"`)) {
            if (!TOKEN.test(name) && !Object.hasOwn(OLDER_COLOURS, name))
                throw new Error(`There is no colour "${name}".`);
            (theme.overrides ??= {})[name] = colour(value, `"${name}"`);
        }
    }
    return theme;
}

// ---------------------------------------------------------------------------------------------------------------------
// Comparing

/** Themes closer together than this look the same at a glance. */
const SAME = 0.025;

/** How different two themes look: 0 is identical, black against white is about 1. */
export function distance(a: Theme, b: Theme): number {
    const colours = (theme: Theme): string[] =>
        (Object.keys(AREAS) as Area[]).flatMap((area) => {
            const { background, text, accent } = areaColours(theme, area);
            return [background, text, accent];
        });
    const others = colours(b).map(oklab);
    const gaps = colours(a).map((colour, i) =>
        Math.hypot(...oklab(colour).map((value, axis) => value - others[i][axis])),
    );
    return gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
}

/** The theme that looks the same as this one, if there is one. */
export function findDuplicate<T extends Theme>(theme: Theme, others: readonly T[]): T | undefined {
    return others.find((other) => distance(theme, other) < SAME && theme.wallpaper?.image === other.wallpaper?.image);
}

// ---------------------------------------------------------------------------------------------------------------------
// Making one from a single colour

export const LOOKS = { black: "Black", dark: "Dark", dim: "Dim", light: "Light" } as const;
export type Look = keyof typeof LOOKS;

/** A complete theme out of one colour. The colour is adjusted if it would be hard to read. */
export function themeFromColour(name: string, colour: string, look: Look): Theme {
    const tinted = (base: string, amount: number): string => mix(base, colour, amount);
    const make = (background: string, sidebar: string, text: string): Theme => {
        const dark = look !== "light";
        const accent = readable(colour, background, dark ? "#ffffff" : "#000000");
        return { name, dark, background, sidebar, text, accent, ...(look === "black" && { mono: true }) };
    };
    switch (look) {
        case "black":
            return make(
                tinted("#000000", 0.03),
                "#000000",
                readable(mix(colour, "#ffffff", 0.3), "#000000", "#ffffff"),
            );
        case "dark":
            return make(tinted("#161616", 0.05), tinted("#0f0f0f", 0.05), tinted("#f4f4f4", 0.06));
        case "dim":
            return make(tinted("#2b2b2b", 0.08), tinted("#222222", 0.08), tinted("#f4f4f4", 0.06));
        case "light":
            return make(tinted("#ffffff", 0.03), tinted("#f4f4f4", 0.08), tinted("#181818", 0.08));
    }
}
