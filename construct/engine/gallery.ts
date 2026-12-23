/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Checks construct/gallery, the themes anyone can pick from inside the app, and with an argument writes them to that
 * file as one list. GitHub runs this on every theme that is sent in, with nothing installed but Node.js.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { contrast, findDuplicate, type Theme } from "../../apps/web/src/construct/themes/theme.ts";
import { ROOT } from "./git.ts";
import { readThemes } from "./themes.ts";

/** Everything wrong with a set of themes, given those that are always there. */
export function findProblems(gallery: readonly (Theme & { id: string })[], builtIn: readonly Theme[]): string[] {
    const problems: string[] = [];
    const seen: Theme[] = [...builtIn];
    for (const theme of gallery) {
        const twin = findDuplicate(theme, seen);
        if (twin) problems.push(`${theme.id}.json looks the same as "${twin.name}".`);
        if (seen.some((other) => other.name.toLowerCase() === theme.name.toLowerCase())) {
            problems.push(`${theme.id}.json: there already is a theme called "${theme.name}".`);
        }
        if (contrast(theme.text, theme.background) < 4.5 || contrast(theme.text, theme.sidebar) < 4.5) {
            problems.push(`${theme.id}.json: its text is hard to read on its background.`);
        }
        seen.push(theme);
    }
    return problems;
}

async function run(output?: string): Promise<void> {
    const folder = (name: string): string => path.join(ROOT, "construct", name);
    const [gallery, builtIn] = await Promise.all([readThemes(folder("gallery")), readThemes(folder("themes"))]);
    const problems = findProblems(gallery, builtIn);
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) throw new Error("The gallery can't be published like this.");
    console.log(`${gallery.length} themes, all fine.`);
    if (output) await fs.writeFile(output, JSON.stringify({ themes: gallery }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    run(process.argv[2]).catch((error: Error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
