/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** A feature described well enough for anyone's agent to build it. Shared as text, so nobody runs anyone else's code. */
export interface Recipe {
    /** Lower-case name with dashes. Also the id of the feature it becomes. */
    id: string;
    name: string;
    description: string;
    author?: string;
    /** What the agent is asked to build. */
    text: string;
}

export const LIMITS = { name: 40, description: 200, author: 40, text: 4000 } as const;

/** Features that are Construct itself, and ids that would be confused with something else. */
const TAKEN = ["core", "element"];
/** How alike two recipes can be, from 0 to 1, before the second adds nothing. */
const SAME = 0.6;

/** Makes a file name out of what someone called their recipe. */
export const slugOf = (name: string): string =>
    name
        .normalize("NFKD")
        .toLowerCase()
        .replace(/\p{M}/gu, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^[^a-z]+|-+$/g, "")
        .slice(0, 40)
        .replace(/-+$/, "");

/**
 * Everything wrong with a recipe. People decide by reading it, so it may not contain anything they would not see, or
 * would not understand when they do.
 */
export function problemsWith(recipe: Recipe): string[] {
    const problems: string[] = [];
    for (const key of ["name", "description", "text"] as const) {
        if (!recipe[key].trim()) problems.push(`The ${key === "text" ? "recipe" : key} is empty.`);
    }
    for (const [key, limit] of Object.entries(LIMITS)) {
        const length = recipe[key as keyof typeof LIMITS]?.length ?? 0;
        const what = key === "text" ? "recipe" : key;
        if (length > limit) problems.push(`The ${what} is ${length - limit} characters too long.`);
    }
    if (!/^[a-z][a-z0-9-]{1,39}$/.test(recipe.id)) problems.push("The name needs at least two ordinary letters.");
    if (TAKEN.includes(recipe.id)) problems.push(`It can't be called "${recipe.name}".`);
    if ([recipe.name, recipe.description, recipe.author ?? ""].some((line) => /[\r\n]/.test(line))) {
        problems.push("Its name, description and author have to be one line each.");
    }

    const all = [recipe.name, recipe.description, recipe.author ?? "", recipe.text].join("\n");
    // Invisible characters, and those that make text appear in another order than it is in. Emoji need two of them.
    const visible = all.replace(/(?<=\p{Extended_Pictographic}\uFE0F?)(?:\u200D|\uFE0F)/gu, "").replace(/[\n\t]/g, "");
    if (/\p{C}|\p{Zl}|\p{Zp}|\p{Variation_Selector}|\u115F|\u1160|\u3164|\uFFA0/u.test(visible)) {
        problems.push("It contains characters that can't be seen.");
    }
    if (
        /\b(?:https?|wss?|ftp):|\b(?:data|file|javascript):\S|\bwww\.|\b[\w-]+\.(?:com|net|org|io|dev|app|xyz|me|co|ru|sh)\b/i.test(
            all,
        )
    ) {
        problems.push("It contains a link or web address, which recipes can't have.");
    }
    if (/<!--|<\/?[a-z][^>]*>/i.test(all)) problems.push("It contains HTML, which recipes can't have.");
    if (/\S{60,}/.test(all)) problems.push("It contains a very long word, which can hide something.");
    if (/^---\s*$|^Construct-\w+:/im.test(recipe.text))
        problems.push("It contains a line that means something to Construct.");
    return problems;
}

/** Writes a recipe the way it is kept in construct/recipes. */
export function formatRecipe({ name, description, author, text }: Omit<Recipe, "id">): string {
    const lines = [`name: ${name}`, `description: ${description}`, ...(author ? [`author: ${author}`] : [])];
    return `---\n${lines.join("\n")}\n---\n\n${text.trim()}\n`;
}

/** Reads a recipe, or throws with the first thing wrong with it. */
export function parseRecipe(id: string, file: string): Recipe {
    const parts = file.replaceAll("\r\n", "\n").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!parts) throw new Error("It has to start with its name and description between two lines of ---.");
    const fields = new Map<string, string>();
    for (const line of parts[1].split("\n")) {
        const field = line.match(/^(name|description|author): (.+)$/);
        if (!field) throw new Error(`This line means nothing: ${line.slice(0, 80)}`);
        fields.set(field[1], field[2].trim());
    }
    const author = fields.get("author");
    return checked({
        id,
        name: fields.get("name") ?? "",
        description: fields.get("description") ?? "",
        ...(author ? { author } : {}),
        text: parts[2].trim(),
    });
}

/** Passes on a recipe from elsewhere if it is complete and nothing is wrong with it. Throws otherwise. */
export function checked(given: unknown): Recipe {
    const { id, name, description, author, text } = (given ?? {}) as Record<string, unknown>;
    if (![id, name, description, text, author ?? ""].every((value) => typeof value === "string")) {
        throw new Error("That isn't a recipe.");
    }
    const recipe = { id, name, description, ...(author ? { author } : {}), text } as Recipe;
    const [problem] = problemsWith(recipe);
    if (problem) throw new Error(problem);
    return recipe;
}

/** Every three words in a row, which stay the same when someone only changes a few. */
function phrases({ text }: Recipe): Set<string> {
    const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    return new Set(words.map((_, i) => words.slice(i, i + 3).join(" ")));
}

/** A recipe that says nearly the same as this one, if there is one. */
export function findCopy(recipe: Recipe, others: readonly Recipe[]): Recipe | undefined {
    const own = phrases(recipe);
    return others.find((other) => {
        const theirs = phrases(other);
        const shared = [...own].filter((phrase) => theirs.has(phrase)).length;
        return shared / (own.size + theirs.size - shared) >= SAME;
    });
}
