/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useEffect, useState } from "react";
import { Button } from "@vector-im/compound-web";

import { host } from "../host";
import { type RegistryEntry } from "../protocol";
import { loadRecipes, proposalUrl } from "../recipes/list";
import { findCopy, LIMITS, problemsWith, type Recipe, slugOf } from "../recipes/recipe";

/** Turns a feature into a recipe, which the user reads and corrects before sending it to GitHub themselves. */
export function ShareRecipe({ entry, onBack }: { entry: RegistryEntry; onBack: () => void }): JSX.Element {
    const [name, setName] = useState(entry.name.slice(0, LIMITS.name));
    const [description, setDescription] = useState("");
    const [author, setAuthor] = useState("");
    const [text, setText] = useState("");
    const [writing, setWriting] = useState(false);
    const [error, setError] = useState<string>();
    const [others, setOthers] = useState<Recipe[]>([]);

    useEffect(() => {
        loadRecipes().then(
            ({ recipes }) => setOthers(recipes),
            () => {}, // GitHub looks for doubles too
        );
    }, []);

    const write = async (): Promise<void> => {
        setWriting(true);
        setError(undefined);
        try {
            const draft = await host.call("recipes.draft", { id: entry.id });
            setDescription(draft.description);
            setText(draft.text);
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setWriting(false);
        }
    };

    const recipe: Recipe = {
        id: slugOf(name),
        name: name.trim(),
        description: description.trim(),
        ...(author.trim() ? { author: author.trim() } : {}),
        text: text.trim(),
    };
    const url = proposalUrl(recipe);
    const copy = findCopy(recipe, others);
    const problems = problemsWith(recipe);
    if (others.some(({ id }) => id === recipe.id)) problems.push("There already is a recipe with this name.");
    else if (copy) problems.push(`It is nearly the same as "${copy.name}".`);
    if (!url && problems.length === 0) problems.push("It is too long to send. Shorten it a little.");
    // Not worth mentioning before there is anything to correct.
    const started = Boolean(text.trim() || description.trim());

    return (
        <section className="mx_ConstructRegistry_details mx_ConstructShare" aria-label={`Share ${entry.name}`}>
            <h2>Share {entry.name}</h2>
            <p className="mx_ConstructRegistry_summary">
                A recipe describes your feature so that other people's agents can build it too. Your code isn't shared.
                Everyone can read a recipe, so leave out anything private.
            </p>
            <label>
                Name
                <input value={name} maxLength={LIMITS.name} onChange={(event) => setName(event.target.value)} />
            </label>
            <div className="mx_ConstructRegistry_controls">
                <Button size="md" kind="secondary" disabled={writing} onClick={() => void write()}>
                    {writing ? "Reading your feature…" : started ? "Write it again" : "Write it for me"}
                </Button>
                {!writing && <span className="mx_ConstructRegistry_meta">Your agent reads its code to do this</span>}
            </div>
            {error && <p role="alert">{error}</p>}
            <label>
                What people get, in one sentence
                <textarea
                    value={description}
                    rows={2}
                    disabled={writing}
                    maxLength={LIMITS.description}
                    onChange={(event) => setDescription(event.target.value)}
                />
            </label>
            <label>
                The recipe
                <textarea
                    value={text}
                    rows={12}
                    disabled={writing}
                    placeholder="What it does, and every number, default and exception that matters"
                    onChange={(event) => setText(event.target.value)}
                />
            </label>
            <label>
                Your name on it, if you like
                <input value={author} maxLength={LIMITS.author} onChange={(event) => setAuthor(event.target.value)} />
            </label>
            {started && problems.length > 0 && (
                <ul className="mx_ConstructShare_problems" aria-live="polite">
                    {problems.map((problem) => (
                        <li key={problem}>{problem}</li>
                    ))}
                </ul>
            )}
            <div className="mx_ConstructRegistry_controls">
                <Button
                    size="md"
                    disabled={problems.length > 0 || writing}
                    onClick={() => window.open(url!, "_blank", "noopener")}
                >
                    Continue on GitHub
                </Button>
                <Button size="md" kind="tertiary" onClick={onBack}>
                    Back
                </Button>
            </div>
            <p className="mx_ConstructRegistry_meta">
                GitHub opens with everything filled in. Send it from there with your own account. It shows up for
                everyone once it's approved.
            </p>
        </section>
    );
}
