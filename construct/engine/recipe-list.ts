/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Checks construct/recipes, the features people can have their own agent build, and with an argument writes them to
 * that file as one list. GitHub runs this on every recipe that is sent in, with nothing installed but Node.js.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { findCopy, parseRecipe, type Recipe } from "../../apps/web/src/construct/recipes/recipe.ts";
import { ROOT } from "./git.ts";

const FOLDER = path.join(ROOT, "construct/recipes");

/** Reads every recipe, checking each by itself. */
export async function readRecipes(): Promise<Recipe[]> {
    const files = (await fs.readdir(FOLDER)).filter((name) => name.endsWith(".md") && name !== "README.md").sort();
    return Promise.all(
        files.map(async (file) => {
            try {
                return parseRecipe(file.slice(0, -".md".length), await fs.readFile(path.join(FOLDER, file), "utf8"));
            } catch (error) {
                throw new Error(`${file}: ${(error as Error).message}`);
            }
        }),
    );
}

/** Everything wrong with a set of recipes together. */
export function findDoubles(recipes: readonly Recipe[]): string[] {
    return recipes.flatMap((recipe, i) => {
        const earlier = recipes.slice(0, i);
        const twin = findCopy(recipe, earlier);
        const taken = earlier.some((other) => other.name.toLowerCase() === recipe.name.toLowerCase());
        return [
            ...(twin ? [`${recipe.id}.md says nearly the same as "${twin.name}".`] : []),
            ...(taken ? [`${recipe.id}.md: there already is a recipe called "${recipe.name}".`] : []),
        ];
    });
}

async function run(output?: string): Promise<void> {
    const recipes = await readRecipes();
    const problems = findDoubles(recipes);
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) throw new Error("The recipes can't be published like this.");
    console.log(`${recipes.length} recipes, all fine.`);
    if (output) await fs.writeFile(output, JSON.stringify({ recipes }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    run(process.argv[2]).catch((error: Error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
