/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";

import { parseTheme, type Theme } from "../../themes/theme";

/** The newest list, put there by .github/workflows/gallery.yml whenever a theme is added. */
const NEWEST = "https://raw.githubusercontent.com/HerrDextro/construct/gallery/index.json";
/** The list as it was when this build was made. */
const BUNDLED = "gallery.json";
const NEW_FILE = "https://github.com/HerrDextro/construct/new/main/construct/gallery";

async function load(url: string): Promise<Theme[]> {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`${response.status}`);
    const { themes } = (await response.json()) as { themes: unknown[] };
    return themes.flatMap((theme) => {
        try {
            return [parseTheme(theme)];
        } catch (error) {
            logger.warn("Skipped a theme from the gallery", error);
            return [];
        }
    });
}

/** Everyone's themes. Also works offline, with those that existed when this build was made. */
export async function loadGallery(): Promise<{ themes: Theme[]; newest: boolean }> {
    try {
        return { themes: await load(NEWEST), newest: true };
    } catch (error) {
        logger.warn("Could not get the newest themes", error);
        return { themes: await load(BUNDLED), newest: false };
    }
}

/** A theme as text, the way it is written in a file. */
export const toText = (theme: Theme): string => JSON.stringify(theme, null, 4) + "\n";

/** GitHub's page for proposing a new file, filled in. The user sends it there, with their own account. */
export function proposalUrl(theme: Theme): string {
    const slug =
        theme.name
            .normalize("NFKD")
            .toLowerCase()
            .replace(/\p{M}/gu, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "theme";
    return `${NEW_FILE}?${new URLSearchParams({ filename: `${slug}.json`, value: toText(theme) }).toString()}`;
}
