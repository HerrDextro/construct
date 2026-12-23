/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { pictures, tokenNames } from "../../themes/areas";
import { themes } from "../../themes/store";
import {
    type Area,
    areaColours,
    type AreaColours,
    AREAS,
    contrast,
    OLDER_COLOURS,
    parseTheme,
    type Theme,
} from "../../themes/theme";
import { ColourField } from "./ColourField";
import { panel } from "./panel";
import { type Pick, pointAtSomething } from "./picker";

/** Changes to one colour closer together than this, as when dragging in the picker, are undone in one go. */
const UNDO_PAUSE_MS = 700;

/** The last change made, to tell whether the next one belongs to it. */
class LastChange {
    private key = "";
    private time = 0;

    /** Notes a change. Returns whether it continues the one before. */
    public continues(key: string): boolean {
        const now = Date.now();
        const same = key === this.key && now - this.time < UNDO_PAUSE_MS;
        this.key = key;
        this.time = now;
        return same;
    }
}

/** Any colour a browser understands as #rrggbb, without its transparency. */
function toHex(colour: string): string {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return "#000000";
    context.fillStyle = "#000000";
    context.fillStyle = colour;
    const result = context.fillStyle;
    if (result.startsWith("#")) return result;
    const parts = result.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
    return `#${parts
        .slice(0, 3)
        .map((part) => Math.round(part).toString(16).padStart(2, "0"))
        .join("")}`;
}

/** What a named colour is right now. */
const currentValue = (name: string): string => toHex(getComputedStyle(document.body).getPropertyValue(name).trim());

const GROUPS: Record<string, string> = {
    text: "Text",
    icon: "Icons",
    bg: "Backgrounds",
    border: "Borders",
    separator: "Lines between things",
};

/** Turns `--cpd-color-bg-action-primary-rest` into its group and "Action primary rest". */
function describeToken(name: string): { group: string; label: string } {
    if (Object.hasOwn(OLDER_COLOURS, name)) return { group: "Messages", label: OLDER_COLOURS[name] };
    const [, group, ...rest] = name.replace("--cpd-color-", "color-").split("-");
    const known = Object.hasOwn(GROUPS, group);
    const words = (known ? rest : [group, ...rest]).join(" ").replace("bg ", "").replace("canvas", "page");
    return { group: known ? GROUPS[group] : "Basic shades", label: words.charAt(0).toUpperCase() + words.slice(1) };
}

/** Follows the user's typing without keeping a name Element could not tell apart from another. */
function NameField({ theme, onRename }: { theme: Theme; onRename: (name: string) => void }): JSX.Element {
    const [draft, setDraft] = useState(theme.name);
    const [problem, setProblem] = useState<string>();
    return (
        <label className="mx_ConstructThemes_field">
            Name
            <input
                type="text"
                value={draft}
                maxLength={40}
                aria-invalid={problem !== undefined}
                onChange={(event) => {
                    const name = event.target.value;
                    setDraft(name);
                    try {
                        parseTheme({ ...theme, name });
                        if (!themes.isFree(name.trim(), theme.name))
                            throw new Error("You already have a theme called that.");
                        setProblem(undefined);
                        onRename(name.trim());
                    } catch (error) {
                        setProblem((error as Error).message);
                    }
                }}
                onBlur={() => {
                    setDraft(theme.name);
                    setProblem(undefined);
                }}
            />
            {problem && <small role="alert">{problem}</small>}
        </label>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
    // Everything Element knows by name is a long list, so nothing is drawn until it is opened.
    const [open, setOpen] = useState(false);
    return (
        <details onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>{title}</summary>
            {open && children}
        </details>
    );
}

interface PartProps {
    theme: Theme;
    /** Changes the theme. Changes with the same key in quick succession are undone together. */
    change: (key: string, next: Theme) => void;
}

function AreaFields({ theme, change, area }: PartProps & { area: Area }): JSX.Element {
    const own = theme.areas?.[area] ?? {};
    const colours = areaColours(theme, area);
    const set = (key: keyof AreaColours, value: string | undefined): void => {
        const { [key]: _, ...rest } = own;
        const next = value === undefined ? rest : { ...rest, [key]: value };
        const { [area]: __, ...others } = theme.areas ?? {};
        const areas = Object.keys(next).length > 0 ? { ...others, [area]: next } : others;
        change(`${area}.${key}`, { ...theme, areas: Object.keys(areas).length > 0 ? areas : undefined });
    };
    return (
        <>
            {(["background", "text", "accent"] as const).map((key) => (
                <ColourField
                    key={key}
                    label={{ background: "Background", text: "Text", accent: "Accent" }[key]}
                    value={colours[key]}
                    onChange={(value) => set(key, value)}
                    onReset={own[key] === undefined ? undefined : () => set(key, undefined)}
                />
            ))}
        </>
    );
}

function TokenFields({ theme, change, names, notes }: PartProps & { names: string[]; notes?: string[] }): JSX.Element {
    const set = (name: string, value: string | undefined): void => {
        const { [name]: _, ...rest } = theme.overrides ?? {};
        const overrides = value === undefined ? rest : { ...rest, [name]: value };
        change(name, { ...theme, overrides: Object.keys(overrides).length > 0 ? overrides : undefined });
    };
    return (
        <>
            {names.map((name, i) => {
                const own = theme.overrides?.[name];
                return (
                    <ColourField
                        key={name}
                        label={describeToken(name).label}
                        note={notes?.[i]}
                        value={own ?? currentValue(name)}
                        onChange={(value) => set(name, value)}
                        onReset={own === undefined ? undefined : () => set(name, undefined)}
                    />
                );
            })}
        </>
    );
}

function EveryColour(props: PartProps): JSX.Element {
    const [query, setQuery] = useState("");
    const all = useMemo(() => [...Object.keys(OLDER_COLOURS), ...tokenNames()], []);
    const groups = new Map<string, string[]>();
    for (const name of all) {
        const { group, label } = describeToken(name);
        if (!`${group} ${label}`.toLowerCase().includes(query.trim().toLowerCase())) continue;
        groups.set(group, [...(groups.get(group) ?? []), name]);
    }
    return (
        <>
            <input
                type="search"
                value={query}
                placeholder={`Search ${all.length} colours`}
                aria-label="Search colours"
                onChange={(event) => setQuery(event.target.value)}
            />
            {[...groups].map(([group, names]) => (
                <React.Fragment key={group}>
                    <h4>{group}</h4>
                    <TokenFields {...props} names={names} />
                </React.Fragment>
            ))}
            {groups.size === 0 && <p>No colour is called that.</p>}
        </>
    );
}

function Pointer(props: PartProps & { root: React.RefObject<HTMLElement | null> }): JSX.Element {
    const [pointing, setPointing] = useState(false);
    const [pick, setPick] = useState<Pick | null>(null);
    const ending = useRef<AbortController>(null);
    useEffect(() => () => ending.current?.abort(), []);

    const point = async (): Promise<void> => {
        if (pointing) return ending.current?.abort();
        ending.current = new AbortController();
        setPointing(true);
        setPick(await pointAtSomething(props.root.current, ending.current.signal));
        setPointing(false);
    };
    return (
        <section>
            <button
                type="button"
                className="mx_ConstructThemes_wide"
                aria-pressed={pointing}
                onClick={() => void point()}
            >
                {pointing ? "Click anything in the window, or press Esc" : "Point at something to colour it"}
            </button>
            {pick && !pointing && (
                <>
                    <h4>Colours of {pick.label}</h4>
                    {pick.colours.length > 0 ? (
                        <TokenFields
                            {...props}
                            names={pick.colours.map(({ name }) => name)}
                            notes={pick.colours.map(({ use }) => use)}
                        />
                    ) : (
                        <p>That has no colours of its own. Try something right next to it.</p>
                    )}
                    {pick.colours.length > 0 && (
                        <p className="mx_ConstructThemes_hint">
                            Everything else that uses these colours changes along.
                        </p>
                    )}
                    {pick.area && (
                        <>
                            <h4>Only in: {AREAS[pick.area]}</h4>
                            <AreaFields {...props} area={pick.area} />
                        </>
                    )}
                </>
            )}
        </section>
    );
}

function Wallpaper({ theme, change }: PartProps): JSX.Element {
    const { image, strength } = theme.wallpaper ?? { image: "", strength: 15 };
    return (
        <>
            <div className="mx_ConstructThemes_pictures" role="radiogroup" aria-label="Picture behind messages">
                {["", ...pictures().keys()].map((name) => (
                    <button
                        key={name}
                        type="button"
                        role="radio"
                        aria-checked={image === name}
                        aria-label={name || "None"}
                        style={name ? { backgroundImage: `url("${pictures().get(name)}")` } : undefined}
                        onClick={() =>
                            change("wallpaper", { ...theme, wallpaper: name ? { image: name, strength } : undefined })
                        }
                    >
                        {name ? null : "None"}
                    </button>
                ))}
            </div>
            {theme.wallpaper && (
                <label className="mx_ConstructThemes_field">
                    How clearly it shows
                    <input
                        type="range"
                        min={1}
                        max={100}
                        value={strength}
                        onChange={(event) =>
                            change("strength", { ...theme, wallpaper: { image, strength: Number(event.target.value) } })
                        }
                    />
                </label>
            )}
        </>
    );
}

/** What about this theme would be hard to read, if anything. */
function readingProblem(theme: Theme): string | undefined {
    const places: [string, AreaColours][] = [
        ["on the background", theme],
        ["on the side panels", { background: theme.sidebar, text: theme.text }],
        ...(Object.keys(theme.areas ?? {}) as Area[]).map((area): [string, AreaColours] => [
            `in: ${AREAS[area]}`,
            areaColours(theme, area),
        ]),
    ];
    const worst = places.find(([, { background, text }]) => contrast(text!, background!) < 4.5);
    return worst && `Text will be hard to read ${worst[0]}.`;
}

/** Changes one of the user's themes, showing every change at once and keeping it. */
export function Editor({
    name,
    root,
}: {
    name: string;
    root: React.RefObject<HTMLElement | null>;
}): JSX.Element | null {
    const theme = themes.getSnapshot().own.find((own) => own.name === name);
    const [past, setPast] = useState<Theme[]>([]);
    const [lastChange] = useState(() => new LastChange());
    if (!theme) return null;

    const keep = (next: Theme): void => {
        themes.change(theme.name, next);
        if (next.name !== name) panel.go({ name: "edit", theme: next.name });
    };
    const change = (key: string, next: Theme): void => {
        if (!lastChange.continues(key)) setPast([...past, theme]);
        keep(next);
    };
    const undo = (): void => {
        lastChange.continues("undo");
        setPast(past.slice(0, -1));
        // A name is changed by typing, letter by letter, so it is left as it is.
        keep({ ...past.at(-1)!, name: theme.name });
    };
    const colour = (key: "background" | "sidebar" | "text" | "accent", label: string, note: string): JSX.Element => (
        <ColourField
            label={label}
            note={note}
            value={theme[key]}
            onChange={(value) => change(key, { ...theme, [key]: value })}
        />
    );
    const optional = (key: "link" | "danger", label: string, follows: string): JSX.Element => (
        <ColourField
            label={label}
            value={theme[key] ?? follows}
            onChange={(value) => change(key, { ...theme, [key]: value })}
            onReset={theme[key] === undefined ? undefined : () => change(key, { ...theme, [key]: undefined })}
        />
    );
    const problem = readingProblem(theme);
    const props = { theme, change };

    return (
        <>
            <NameField theme={theme} onRename={(name) => keep({ ...theme, name })} />
            <div className="mx_ConstructThemes_actions">
                <button type="button" disabled={past.length === 0} onClick={undo}>
                    Undo
                </button>
                <button type="button" onClick={() => panel.go({ name: "share", theme })}>
                    Share
                </button>
            </div>
            <section>
                {colour("background", "Background", "Messages and dialogs")}
                {colour("sidebar", "Side panels", "Spaces and the room list")}
                {colour("text", "Text", "All greys are mixed from this and the background")}
                {colour("accent", "Accent", "Buttons, switches and unread rooms")}
                {optional("link", "Links", theme.accent)}
                {optional("danger", "Errors and warnings", currentValue("--cpd-color-text-critical-primary"))}
                {problem && (
                    <p className="mx_ConstructThemes_warning" role="status">
                        {problem}
                    </p>
                )}
                <label className="mx_ConstructSwitch">
                    <input
                        type="checkbox"
                        checked={theme.mono ?? false}
                        onChange={() => change("mono", { ...theme, mono: theme.mono ? undefined : true })}
                    />
                    <span>
                        One colour for everything
                        <small>Names, links and placeholder pictures use the accent too</small>
                    </span>
                </label>
                <label className="mx_ConstructSwitch">
                    <input
                        type="checkbox"
                        checked={theme.dark}
                        onChange={() => change("dark", { ...theme, dark: !theme.dark })}
                    />
                    <span>
                        Dark theme
                        <small>Has to match the background, for shadows, code and scroll bars</small>
                    </span>
                </label>
            </section>
            <Pointer {...props} root={root} />
            <section>
                <Section title="Picture behind messages">
                    <Wallpaper {...props} />
                </Section>
                {(Object.keys(AREAS) as Area[]).map((area) => (
                    <Section key={area} title={AREAS[area]}>
                        <AreaFields {...props} area={area} />
                    </Section>
                ))}
                <Section title="Every single colour">
                    <EveryColour {...props} />
                </Section>
            </section>
        </>
    );
}
