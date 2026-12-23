/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";

import { checked, formatRecipe, type Recipe } from "./recipe";

/** The newest list, put there by .github/workflows/recipes.yml whenever a recipe is approved. */
const NEWEST = "https://raw.githubusercontent.com/HerrDextro/construct/recipe-list/recipes.json";
/** The list as it was when this build was made. */
const BUNDLED = "recipes.json";
const NEW_FILE = "https://github.com/HerrDextro/construct/new/main/construct/recipes";
/** GitHub refuses links from about 7500 characters. */
const MAX_LINK = 7000;

async function load(url: string): Promise<Recipe[]> {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`${response.status}`);
    const { recipes } = (await response.json()) as { recipes: unknown[] };
    return recipes.flatMap((recipe) => {
        try {
            return [checked(recipe)];
        } catch (error) {
            logger.warn("Skipped a recipe from the list", error);
            return [];
        }
    });
}

/** Everyone's recipes. Also works offline, with those that existed when this build was made. */
export async function loadRecipes(): Promise<{ recipes: Recipe[]; newest: boolean }> {
    try {
        return { recipes: await load(NEWEST), newest: true };
    } catch (error) {
        logger.warn("Could not get the newest recipes", error);
        return { recipes: await load(BUNDLED), newest: false };
    }
}

/** GitHub's page for proposing a new file, filled in, or null if it would not fit. The user sends it there. */
export function proposalUrl(recipe: Recipe): string | null {
    const query = new URLSearchParams({ filename: `${recipe.id}.md`, value: formatRecipe(recipe) });
    const url = `${NEW_FILE}?${query.toString()}`;
    return url.length > MAX_LINK ? null : url;
}
