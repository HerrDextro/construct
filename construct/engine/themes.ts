/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import fs from "node:fs/promises";
import path from "node:path";

import { expandTheme, parseTheme, type Theme } from "../../apps/web/src/construct/themes/theme.ts";
import { ROOT } from "./git.ts";

const CONSTRUCT = path.join(ROOT, "construct");
const PICTURES = "assets/backgrounds";

/** Reads a folder of themes, checking each. The file's name, without its ending, becomes the theme's id. */
export async function readThemes(folder: string): Promise<(Theme & { id: string })[]> {
    const files = (await fs.readdir(folder)).filter((name) => name.endsWith(".json")).sort();
    return Promise.all(
        files.map(async (file) => {
            try {
                const theme = parseTheme(JSON.parse(await fs.readFile(path.join(folder, file), "utf8")));
                return { id: file.slice(0, -".json".length), ...theme };
            } catch (error) {
                throw new Error(`${file}: ${(error as Error).message}`);
            }
        }),
    );
}

/** Writes the config the client loads: construct/config.json plus every theme and background picture. */
export async function writeConfig(outputPath: string): Promise<void> {
    const config = JSON.parse(await fs.readFile(path.join(CONSTRUCT, "config.json"), "utf8"));
    const [themes, pictures] = await Promise.all([
        readThemes(path.join(CONSTRUCT, "themes")),
        fs.readdir(path.join(CONSTRUCT, PICTURES)),
    ]);
    config.setting_defaults = { ...config.setting_defaults, custom_themes: themes.map(expandTheme) };
    config.branding = {
        ...config.branding,
        // Element shows one of these at random behind its sign-in screens.
        welcome_background_url: pictures.sort().map((file) => `construct/${path.basename(PICTURES)}/${file}`),
    };
    await fs.writeFile(path.join(outputPath, "config.json"), JSON.stringify(config));
}
