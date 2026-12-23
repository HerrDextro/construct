/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, {
    type JSX,
    type ReactNode,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import classNames from "classnames";

import { themes } from "../../themes/store";
import { findDuplicate, type Look, LOOKS, parseTheme, type Theme, themeFromColour } from "../../themes/theme";
import { Editor } from "./Editor";
import { loadGallery, proposalUrl, toText } from "./gallery";
import { type Page, panel } from "./panel";
import { Preview } from "./Preview";

const edit = (theme: Theme): void => panel.go({ name: "edit", theme: theme.name });
const openPage = (url: string): void => void window.open(url, "_blank", "noopener");

/** A theme as a picture with its name, to choose from a grid. */
function ThemeCard(props: { theme: Theme; chosen?: boolean; note?: ReactNode; onChoose: () => void }): JSX.Element {
    return (
        <li>
            <button
                type="button"
                className={classNames("mx_ConstructThemes_card", { mx_ConstructThemes_card_chosen: props.chosen })}
                aria-pressed={props.chosen}
                onClick={props.onChoose}
            >
                <Preview theme={props.theme} />
                <span>{props.theme.name}</span>
                {props.note && <small>{props.note}</small>}
            </button>
        </li>
    );
}

function ListPage(): JSX.Element {
    const { own, builtIn, current } = useSyncExternalStore(themes.subscribe, themes.getSnapshot);
    const [confirming, setConfirming] = useState(false);
    const chosen = [...own, ...builtIn].find((theme) => current === `custom-${theme.name}`);
    const grid = (list: readonly Theme[]): JSX.Element => (
        <ul className="mx_ConstructThemes_grid">
            {list.map((theme) => (
                <ThemeCard
                    key={theme.name}
                    theme={theme}
                    chosen={theme === chosen}
                    onChoose={() => {
                        setConfirming(false);
                        themes.use(theme);
                    }}
                />
            ))}
        </ul>
    );
    return (
        <>
            <div className="mx_ConstructThemes_actions">
                <button type="button" className="mx_ConstructThemes_primary" onClick={() => panel.go({ name: "new" })}>
                    New theme
                </button>
                <button type="button" onClick={() => panel.go({ name: "gallery" })}>
                    Get more
                </button>
                <button type="button" onClick={() => panel.go({ name: "import" })}>
                    Paste one
                </button>
            </div>
            {chosen && (
                <section>
                    <h3>In use: {chosen.name}</h3>
                    <div className="mx_ConstructThemes_actions">
                        {themes.isOwn(chosen) ? (
                            <>
                                <button type="button" onClick={() => edit(chosen)}>
                                    Edit
                                </button>
                                <button type="button" onClick={() => edit(themes.add(chosen))}>
                                    Make a copy
                                </button>
                                <button type="button" onClick={() => panel.go({ name: "share", theme: chosen })}>
                                    Share
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (confirming) themes.remove(chosen);
                                        setConfirming(!confirming);
                                    }}
                                >
                                    {confirming ? "Delete for good" : "Delete"}
                                </button>
                            </>
                        ) : (
                            <button type="button" onClick={() => edit(themes.add(chosen))}>
                                Edit a copy
                            </button>
                        )}
                    </div>
                </section>
            )}
            {own.length > 0 && (
                <section>
                    <h3>Yours</h3>
                    {grid(own)}
                </section>
            )}
            <section>
                <h3>Came with Construct</h3>
                {grid(builtIn)}
            </section>
        </>
    );
}

function NewPage(): JSX.Element {
    const [name, setName] = useState("My theme");
    const [colour, setColour] = useState("#22c55e");
    const create = (theme: Theme): void => {
        let chosen = name.trim();
        try {
            parseTheme({ ...theme, name: chosen });
        } catch {
            chosen = "My theme";
        }
        edit(themes.add({ ...theme, name: chosen, author: undefined }));
    };
    return (
        <>
            <label className="mx_ConstructThemes_field">
                Name
                <input type="text" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
            </label>
            <section>
                <h3>Start from one colour</h3>
                <label className="mx_ConstructThemes_seed">
                    <input type="color" value={colour} onChange={(event) => setColour(event.target.value)} />
                    Pick any colour, then how it should look
                </label>
                <ul className="mx_ConstructThemes_grid">
                    {(Object.keys(LOOKS) as Look[]).map((look) => {
                        const theme = themeFromColour(LOOKS[look], colour, look);
                        return <ThemeCard key={look} theme={theme} onChoose={() => create(theme)} />;
                    })}
                </ul>
            </section>
            <section>
                <h3>Or from the theme you have now</h3>
                <button
                    type="button"
                    className="mx_ConstructThemes_wide"
                    onClick={() => create(themes.current ?? themes.getSnapshot().builtIn[0])}
                >
                    Copy {(themes.current ?? themes.getSnapshot().builtIn[0]).name}
                </button>
            </section>
        </>
    );
}

function GalleryPage(): JSX.Element {
    const [gallery, setGallery] = useState<Awaited<ReturnType<typeof loadGallery>> | Error>();
    const [query, setQuery] = useState("");
    const { own, current } = useSyncExternalStore(themes.subscribe, themes.getSnapshot);
    useEffect(() => void loadGallery().then(setGallery, setGallery), []);

    if (!gallery) return <p role="status">Getting everyone's themes…</p>;
    if (gallery instanceof Error) return <p role="alert">The themes could not be loaded. Are you online?</p>;
    const wanted = query.trim().toLowerCase();
    const found = gallery.themes.filter(({ name, author, dark }) =>
        `${name} ${author ?? ""} ${dark ? "dark" : "light"}`.toLowerCase().includes(wanted),
    );
    return (
        <>
            {!gallery.newest && <p>The newest ones can't be loaded right now. These came with Construct.</p>}
            <input
                type="search"
                value={query}
                placeholder="Search by name, maker, dark or light"
                aria-label="Search themes"
                onChange={(event) => setQuery(event.target.value)}
            />
            <ul className="mx_ConstructThemes_grid">
                {found.map((theme) => {
                    const mine = findDuplicate(theme, own);
                    return (
                        <ThemeCard
                            key={theme.name}
                            theme={theme}
                            chosen={mine && current === `custom-${mine.name}`}
                            note={mine ? "You have this" : `By ${theme.author ?? "someone"}`}
                            onChoose={() => (mine ? themes.use(mine) : themes.add(theme))}
                        />
                    );
                })}
            </ul>
            {found.length === 0 && <p>No theme matches that.</p>}
            <p className="mx_ConstructThemes_hint">
                Click one to keep and use it. To add yours for everyone, open it and press Share.
            </p>
        </>
    );
}

function ImportPage(): JSX.Element {
    const [text, setText] = useState("");
    const [problem, setProblem] = useState<string>();
    const add = (): void => {
        try {
            edit(themes.add(parseTheme(JSON.parse(text))));
        } catch (error) {
            setProblem(
                error instanceof SyntaxError
                    ? "That is not a complete theme. Copy all of it."
                    : (error as Error).message,
            );
        }
    };
    return (
        <>
            <label className="mx_ConstructThemes_field">
                Paste a theme someone sent you
                <textarea rows={12} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
            </label>
            {problem && <p role="alert">{problem}</p>}
            <button type="button" className="mx_ConstructThemes_primary" disabled={!text.trim()} onClick={add}>
                Add it
            </button>
        </>
    );
}

function SharePage({ theme }: { theme: Theme }): JSX.Element {
    const [author, setAuthor] = useState(theme.author ?? "");
    const [copied, setCopied] = useState(false);
    const [twin, setTwin] = useState<Theme | null>();
    useEffect(() => {
        const compare = (gallery: readonly Theme[]): void =>
            setTwin(findDuplicate(theme, [...themes.getSnapshot().builtIn, ...gallery]) ?? null);
        loadGallery().then(
            ({ themes }) => compare(themes),
            () => compare([]),
        );
    }, [theme]);

    let shared: Theme = theme;
    let problem: string | undefined;
    try {
        shared = parseTheme({ ...theme, author: author.trim() || undefined });
    } catch (error) {
        problem = (error as Error).message;
    }
    return (
        <>
            <Preview theme={theme} />
            <section>
                <h3>Send it to someone</h3>
                <button
                    type="button"
                    className="mx_ConstructThemes_wide"
                    onClick={() => void navigator.clipboard.writeText(toText(shared)).then(() => setCopied(true))}
                >
                    {copied ? "Copied" : "Copy as text"}
                </button>
                <p className="mx_ConstructThemes_hint">They can add it with “Paste one”.</p>
            </section>
            <section>
                <h3>Add it to the gallery</h3>
                {twin === undefined && <p role="status">Checking whether it's new…</p>}
                {twin && <p>The gallery already has one that looks the same: {twin.name}.</p>}
                {twin === null && (
                    <>
                        <label className="mx_ConstructThemes_field">
                            Your name, if you want it shown
                            <input
                                type="text"
                                value={author}
                                maxLength={40}
                                onChange={(e) => setAuthor(e.target.value)}
                            />
                            {problem && <small role="alert">{problem}</small>}
                        </label>
                        <button
                            type="button"
                            className="mx_ConstructThemes_wide"
                            disabled={problem !== undefined}
                            onClick={() => openPage(proposalUrl(shared))}
                        >
                            Open it on GitHub
                        </button>
                        <p className="mx_ConstructThemes_hint">
                            You need a GitHub account. Press “Commit changes” there, then “Create pull request”. It is
                            in everyone's gallery once it's approved.
                        </p>
                    </>
                )}
            </section>
        </>
    );
}

const TITLES: Record<Page["name"], string> = {
    list: "Themes",
    new: "New theme",
    gallery: "Get more themes",
    import: "Paste a theme",
    edit: "Edit theme",
    share: "Share theme",
};

/** The panel next to the app for choosing, making and getting themes. The app stays usable, and shows every change. */
export function ThemePanel(): JSX.Element | null {
    const { page } = useSyncExternalStore(panel.subscribe, panel.getSnapshot);
    useSyncExternalStore(themes.subscribe, themes.getSnapshot);
    const [left, setLeft] = useState(false);
    const root = useRef<HTMLElement>(null);
    const side = left ? "left" : "right";
    const isOpen = page !== null;
    // So that the app makes room for it, see theme-editor.css.
    useLayoutEffect(() => {
        if (!isOpen) return;
        document.body.dataset.constructThemes = side;
        return () => {
            delete document.body.dataset.constructThemes;
        };
    }, [isOpen, side]);
    if (!page) return null;

    return (
        <aside ref={root} className="mx_ConstructThemes" data-side={side} aria-label={TITLES[page.name]}>
            <header>
                {page.name !== "list" && (
                    <button type="button" aria-label="Back" onClick={() => panel.go({ name: "list" })}>
                        ←
                    </button>
                )}
                <h2>{TITLES[page.name]}</h2>
                <button type="button" onClick={() => setLeft(!left)}>
                    {left ? "Move right" : "Move left"}
                </button>
                <button type="button" aria-label="Close" onClick={() => panel.go(null)}>
                    ×
                </button>
            </header>
            <div className="mx_ConstructThemes_page">
                {page.name === "list" && <ListPage />}
                {page.name === "new" && <NewPage />}
                {page.name === "gallery" && <GalleryPage />}
                {page.name === "import" && <ImportPage />}
                {page.name === "edit" && <Editor name={page.theme} root={root} />}
                {page.name === "share" && <SharePage theme={page.theme} />}
            </div>
        </aside>
    );
}
