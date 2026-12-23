/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type ReactNode, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@vector-im/compound-web";
import classNames from "classnames";

import BaseDialog from "../../components/views/dialogs/BaseDialog";
import { agents } from "../agents";
import { features } from "../features";
import { host, WorkshopMissingError } from "../host";
import { ModelsPanel } from "./ModelsPanel";
import { RecipesPanel } from "./RecipesPanel";
import { SetupOffer } from "./SetupOffer";
import { ShareRecipe } from "./ShareRecipe";
import { UpdatesPanel } from "./UpdatesPanel";
import { type FileChange, type Registry, type RegistryEntry, type UpdateCheck } from "../protocol";

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`;
const formatDate = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

/** Adds up the files an entry touched across all its commits. */
function filesOf(entry: RegistryEntry): FileChange[] {
    const files = new Map<string, FileChange>();
    for (const file of entry.changes.flatMap((change) => change.files)) {
        const known = files.get(file.path);
        files.set(file.path, {
            path: file.path,
            added: file.added + (known?.added ?? 0),
            removed: file.removed + (known?.removed ?? 0),
        });
    }
    return [...files.values()].sort((a, b) => b.added + b.removed - (a.added + a.removed));
}

/** Added and removed lines as numbers and a small bar, like GitHub's. */
function LineCount({ added, removed }: { added: number; removed: number }): JSX.Element {
    const blocks = 5;
    const green = added + removed === 0 ? 0 : Math.round((added / (added + removed)) * blocks);
    return (
        <span className="mx_ConstructLines">
            <ins>+{added}</ins> <del>−{removed}</del>
            <span aria-hidden="true" className="mx_ConstructLines_bar">
                {Array.from({ length: blocks }, (_, i) => (
                    <i key={i} data-kind={i < green ? "added" : "removed"} />
                ))}
            </span>
        </span>
    );
}

function Diff({ text }: { text: string }): JSX.Element {
    // Everything before the first hunk only repeats the file name.
    const lines = text.slice(Math.max(0, text.indexOf("\n@@") + 1)).split("\n");
    const kinds: Record<string, string> = { "+": "added", "-": "removed", "@": "hunk" };
    return (
        <pre className="mx_ConstructDiff">
            {lines.map((line, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- the lines of a diff never change
                <span key={i} data-kind={kinds[line[0]]}>
                    {line + "\n"}
                </span>
            ))}
        </pre>
    );
}

/** One file of an entry, which opens to show what each of the entry's commits did to it. */
function FileRow({ entry, file }: { entry: RegistryEntry; file: FileChange }): JSX.Element {
    const [diffs, setDiffs] = useState<string[] | null>(null);
    const load = async (): Promise<void> => {
        if (diffs) return;
        const changes = entry.changes.filter((change) => change.files.some((f) => f.path === file.path));
        const loaded = changes.map((change) => host.call("registry.diff", { sha: change.sha, path: file.path }));
        setDiffs(await Promise.all(loaded).catch((error: Error) => [error.message]));
    };
    const slash = file.path.lastIndexOf("/") + 1;
    return (
        <details onToggle={(event) => event.currentTarget.open && void load()}>
            <summary>
                <span className="mx_ConstructRegistry_path">
                    <span>{file.path.slice(0, slash)}</span>
                    {file.path.slice(slash)}
                </span>
                <LineCount added={file.added} removed={file.removed} />
            </summary>
            {diffs ? (
                // oxlint-disable-next-line react/no-array-index-key -- past commits never change
                diffs.map((diff, i) => <Diff key={i} text={diff} />)
            ) : (
                <p>Loading…</p>
            )}
        </details>
    );
}

/** One feature's switch. Its name is only needed where it is not above it already. */
function FeatureSwitch({ id, named = false }: { id: string; named?: boolean }): JSX.Element | null {
    const on = useSyncExternalStore(features.subscribe, () => features.isOn(id));
    const feature = features.get(id);
    if (!feature) return null;
    return (
        <label className="mx_ConstructSwitch">
            {/* oxlint-disable-next-line jsx-a11y/role-has-required-aria-props -- a checkbox reports `checked` itself */}
            <input type="checkbox" role="switch" checked={on} onChange={() => features.setOn(id, !on)} />
            <span>
                {named ? feature.name : on ? "On" : "Off"}
                <small>{feature.description}</small>
            </span>
        </label>
    );
}

function EntryDetails({ entry, onChanged }: { entry: RegistryEntry; onChanged: () => void }): JSX.Element {
    const [state, setState] = useState<"idle" | "confirm" | "working" | "reload">("idle");
    const [sharing, setSharing] = useState(false);
    const [error, setError] = useState<string>();
    const removed = entry.state === "removed";
    const files = filesOf(entry);

    const setInstalled = async (installed: boolean): Promise<void> => {
        setState("working");
        setError(undefined);
        try {
            await host.call("registry.setInstalled", { id: entry.id, installed });
            setState("reload");
            onChanged();
        } catch (e) {
            setError((e as Error).message);
            setState("idle");
        }
    };

    const controls: Record<typeof state, ReactNode> = {
        idle: removed ? (
            <Button size="md" kind="secondary" onClick={() => void setInstalled(true)}>
                Put it back
            </Button>
        ) : (
            <Button size="md" kind="secondary" onClick={() => setState("confirm")}>
                Remove the code
            </Button>
        ),
        confirm: (
            <>
                <span>You can put it back later.</span>
                <Button size="md" destructive onClick={() => void setInstalled(false)}>
                    Remove {entry.name}
                </Button>
                <Button size="md" kind="tertiary" onClick={() => setState("idle")}>
                    Cancel
                </Button>
            </>
        ),
        working: <span role="status">Rebuilding Construct. This takes about a minute…</span>,
        reload: (
            <Button size="md" onClick={() => host.tellShell("reload")}>
                Reload to finish
            </Button>
        ),
    };

    if (sharing) return <ShareRecipe entry={entry} onBack={() => setSharing(false)} />;
    return (
        <section className="mx_ConstructRegistry_details" aria-label={entry.name}>
            <h2>{entry.name}</h2>
            <p className="mx_ConstructRegistry_meta">
                {removed ? "Removed" : "Added"} {formatDate(entry.changes.at(removed ? -1 : 0)!.date)} ·{" "}
                {plural(entry.changes.length, "commit")} · {plural(files.length, "file")}
            </p>
            {entry.recipe && <p className="mx_ConstructRegistry_meta">Built from a recipe</p>}
            {entry.prompt && <blockquote>/summon {entry.prompt}</blockquote>}
            {!removed && <FeatureSwitch id={entry.id} />}
            {entry.summary && <p className="mx_ConstructRegistry_summary">{entry.summary}</p>}
            {entry.kind !== "core" && (
                <div className="mx_ConstructRegistry_controls">
                    {state === "idle" && entry.kind === "feature" && !removed && !entry.recipe && (
                        <Button size="md" kind="secondary" onClick={() => setSharing(true)}>
                            Share as a recipe
                        </Button>
                    )}
                    {controls[state]}
                </div>
            )}
            {error && <p role="alert">{error}</p>}
            <h3>Files</h3>
            <div className="mx_ConstructRegistry_files">
                {files.map((file) => (
                    <FileRow key={file.path} entry={entry} file={file} />
                ))}
            </div>
        </section>
    );
}

function ElementDetails({ registry, onLeave }: { registry: Registry; onLeave: () => void }): JSX.Element {
    const [check, setCheck] = useState<UpdateCheck | "checking" | Error>();
    const run = (): void => {
        setCheck("checking");
        host.call("update.check").then(setCheck, setCheck);
    };
    const { files, added, removed } = registry.totals;
    return (
        <section className="mx_ConstructRegistry_details" aria-label="Element">
            <h2>Element {registry.base.tag}</h2>
            <p className="mx_ConstructRegistry_meta">The client Construct is built on</p>
            <p>
                {plural(files, "file")} differ from it: <LineCount added={added} removed={removed} />
            </p>
            {check === undefined && (
                <Button size="md" kind="secondary" onClick={run}>
                    Check for a newer Element
                </Button>
            )}
            {check === "checking" && <p role="status">Comparing the newest Element with your changes…</p>}
            {check instanceof Error && <p role="alert">{check.message}</p>}
            {typeof check === "object" && "current" in check && !check.latest && <p>You have the newest Element.</p>}
            {typeof check === "object" && "current" in check && check.latest && (
                <>
                    <h3>Element {check.latest} is out</h3>
                    {check.conflicts.length === 0 ? (
                        <p>It doesn't clash with any of your changes.</p>
                    ) : (
                        <>
                            <p>It changes some of the same files as you. An agent will combine them.</p>
                            <ul>
                                {check.conflicts.map(({ path, features }) => (
                                    <li key={path}>
                                        <code>{path}</code> ({features.join(", ")})
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                    <Button
                        size="md"
                        onClick={() => {
                            void agents.upgrade(check.latest!);
                            onLeave();
                        }}
                    >
                        Update to {check.latest}
                    </Button>
                    <h3>What's new</h3>
                    <ul className="mx_ConstructRegistry_notes">
                        {check.notes.map((note, i) => (
                            // oxlint-disable-next-line react/no-array-index-key -- a finished list that never changes
                            <li key={i}>{note}</li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}

export type ConstructTab = "changes" | "recipes" | "models" | "updates";

const TABS: Record<ConstructTab, string> = {
    changes: "Changes",
    recipes: "Recipes",
    models: "Models",
    updates: "Updates",
};

interface RegistryDialogProps {
    /** Which part to open. */
    tab?: ConstructTab;
    /** The entry to show first. */
    entryId?: string;
    onFinished: () => void;
}

const BASE = "element";

/** Everything changed over base Element, as a line of changes growing out of it. */
function Changes({ entryId, onFinished }: Omit<RegistryDialogProps, "tab">): JSX.Element {
    const [registry, setRegistry] = useState<Registry | Error>();
    const [selected, setSelected] = useState(entryId);
    useSyncExternalStore(features.subscribe, () => allSwitches());

    const load = useCallback(() => void host.call("registry.read").then(setRegistry, setRegistry), []);
    useEffect(load, [load]);

    if (registry instanceof WorkshopMissingError) {
        return (
            <>
                <SetupOffer />
                <div className="mx_ConstructRegistry_details">
                    <h3>Features</h3>
                    {features.list().map(({ id }) => (
                        <FeatureSwitch key={id} id={id} named />
                    ))}
                </div>
            </>
        );
    }
    if (registry instanceof Error) return <p role="alert">{registry.message}</p>;
    if (!registry) return <p role="status">Reading the change history…</p>;
    const newestFirst = [...registry.entries].reverse();
    const current = selected ?? newestFirst[0]?.id ?? BASE;
    const entry = registry.entries.find(({ id }) => id === current);
    const node = (id: string, name: string, note: string, state: string): JSX.Element => (
        <li key={id} data-state={state}>
            <button
                type="button"
                className={classNames({ mx_ConstructRegistry_current: id === current })}
                aria-current={id === current}
                onClick={() => setSelected(id)}
            >
                {name}
                <small>{note}</small>
            </button>
        </li>
    );
    const stateOf = ({ id, state }: RegistryEntry): string =>
        state === "removed" ? "removed" : features.get(id) && !features.isOn(id) ? "off" : "on";
    return (
        <div className="mx_ConstructRegistry_columns">
            <ol className="mx_ConstructRegistry_graph" aria-label="Changes, newest first">
                {newestFirst.map((e) => {
                    const state = stateOf(e);
                    const note = state === "on" ? formatDate(e.changes[0].date) : state === "off" ? "Off" : "Removed";
                    return node(e.id, e.name, note, state);
                })}
                {node(BASE, `Element ${registry.base.tag}`, "Base", "base")}
            </ol>
            {entry ? (
                <EntryDetails key={entry.id} entry={entry} onChanged={load} />
            ) : (
                <ElementDetails registry={registry} onLeave={onFinished} />
            )}
        </div>
    );
}

/** The window behind the rabbit: what was changed, what others came up with, which models do the work, and updates. */
export function RegistryDialog({ tab = "changes", entryId, onFinished }: RegistryDialogProps): JSX.Element {
    const [current, setCurrent] = useState(tab);
    return (
        <BaseDialog className="mx_ConstructRegistry" title="Construct" onFinished={onFinished} fixedWidth={false}>
            <nav className="mx_ConstructTabs" aria-label="Construct">
                {(Object.keys(TABS) as ConstructTab[]).map((id) => (
                    <button key={id} type="button" aria-current={id === current} onClick={() => setCurrent(id)}>
                        {TABS[id]}
                    </button>
                ))}
            </nav>
            {current === "changes" && <Changes entryId={entryId} onFinished={onFinished} />}
            {current === "recipes" && <RecipesPanel onLeave={onFinished} />}
            {current === "models" && <ModelsPanel />}
            {current === "updates" && <UpdatesPanel />}
        </BaseDialog>
    );
}

/** Changes whenever any feature is switched, so the graph redraws. */
const allSwitches = (): string => JSON.stringify(localStorage.getItem("construct_features"));
