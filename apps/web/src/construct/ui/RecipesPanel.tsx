/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useEffect, useState } from "react";
import { Button } from "@vector-im/compound-web";

import { agents } from "../agents";
import { host } from "../host";
import { loadRecipes } from "../recipes/list";
import { type Recipe } from "../recipes/recipe";

function Details({ recipe, owned, onLeave }: { recipe: Recipe; owned: boolean; onLeave: () => void }): JSX.Element {
    const build = (): void => {
        void agents.addRecipe(recipe);
        onLeave(); // its progress shows in the corner
    };
    return (
        <section className="mx_ConstructRegistry_details" aria-label={recipe.name}>
            <h2>{recipe.name}</h2>
            {recipe.author && <p className="mx_ConstructRegistry_meta">by {recipe.author}</p>}
            <p className="mx_ConstructRegistry_summary">{recipe.description}</p>
            <h3>The recipe</h3>
            <div className="mx_ConstructRecipe_text">{recipe.text}</div>
            {owned ? (
                <p className="mx_ConstructRegistry_meta">You have this one.</p>
            ) : (
                <>
                    <div className="mx_ConstructWarning" role="note">
                        <strong>Someone you don't know wrote this. Read all of it first.</strong>
                        <p>
                            Your own agent writes the code, and a second one checks it, but neither notices everything.
                            A bad change can read your messages, take over your account or break your client. If
                            something in here isn't needed for what it promises, don't build it.
                        </p>
                    </div>
                    <div className="mx_ConstructRegistry_controls">
                        <Button size="md" onClick={build}>
                            I've read it, build it
                        </Button>
                        <span className="mx_ConstructRegistry_meta">Uses your model, and takes some minutes</span>
                    </div>
                </>
            )}
        </section>
    );
}

/** Features other people thought of, as text that the user's own agent can build. */
export function RecipesPanel({ onLeave }: { onLeave: () => void }): JSX.Element {
    const [list, setList] = useState<{ recipes: Recipe[]; newest: boolean } | Error>();
    const [owned, setOwned] = useState<ReadonlySet<string>>(new Set());
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState<string>();

    useEffect(() => {
        loadRecipes().then(setList, setList);
        host.call("registry.read").then(
            ({ entries }) => setOwned(new Set(entries.filter((e) => e.state === "active").map((e) => e.id))),
            () => {}, // no workshop yet, so nothing of their own either
        );
    }, []);

    if (!list) return <p role="status">Getting the newest recipes…</p>;
    if (list instanceof Error) return <p role="alert">The recipes can't be read right now.</p>;
    const words = query.toLowerCase().split(/\s+/);
    const shown = list.recipes.filter(({ name, description, author = "" }) => {
        const all = `${name} ${description} ${author}`.toLowerCase();
        return words.every((word) => all.includes(word));
    });
    const recipe = shown.find(({ id }) => id === selected) ?? shown[0];
    return (
        <div className="mx_ConstructRegistry_columns">
            <div className="mx_ConstructRecipes">
                <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search recipes"
                    aria-label="Search recipes"
                />
                {!list.newest && <p className="mx_ConstructRegistry_meta">Offline, so new ones may be missing.</p>}
                <ul>
                    {shown.map(({ id, name, description }) => (
                        <li key={id}>
                            <button type="button" aria-current={id === recipe?.id} onClick={() => setSelected(id)}>
                                {name}
                                <small>{owned.has(id) ? "You have this" : description}</small>
                            </button>
                        </li>
                    ))}
                </ul>
                <p className="mx_ConstructRegistry_meta">
                    To share your own, pick a feature under Changes and press Share as a recipe.
                </p>
            </div>
            {recipe ? (
                <Details key={recipe.id} recipe={recipe} owned={owned.has(recipe.id)} onLeave={onLeave} />
            ) : (
                <p>{query ? "Nothing matches." : "There are no recipes yet. Yours can be the first."}</p>
            )}
        </div>
    );
}
