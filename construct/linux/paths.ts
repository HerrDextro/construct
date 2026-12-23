/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** This folder. The installed app also has the client it came with in here, under `web`. */
export const APP = import.meta.dirname;

/** The picture for windows and the tray. The installed app has it in here too. */
export const ICON = [path.join(APP, "icon.png"), path.join(APP, "../assets/icon.png")].find((file) =>
    existsSync(file),
)!;

/** Browser profile, keys and window state. Overridable so that tests never touch the real session. */
export const PROFILE =
    process.env.CONSTRUCT_PROFILE_DIR ??
    path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share"), "construct");

const read = (file: string): string | undefined => {
    try {
        return readFileSync(file, "utf8");
    } catch {
        return undefined;
    }
};

let repo: string | undefined;

/** The checkout agents work in, or undefined when only the client itself is installed. */
export const getRepo = (): string | undefined => repo;

/** Looks for the checkout: `--repo`, a folder this app is in, or where the workshop setup put it. */
export function locateRepo(): void {
    const candidates: string[] = [];
    const flag = process.argv.indexOf("--repo");
    if (flag >= 0 && process.argv[flag + 1]) candidates.push(process.argv[flag + 1]);
    for (let folder = APP; folder !== path.dirname(folder); folder = path.dirname(folder)) candidates.push(folder);
    const workshop = read(path.join(PROFILE, "workshop.txt"))?.trim();
    if (workshop) candidates.push(workshop);
    repo = candidates.find((folder) => existsSync(path.join(folder, "construct/engine/main.ts")));
}

const stateFile = (...parts: string[]): string => path.join(repo!, ".construct", ...parts);
export const buildFolder = (name: string): string => stateFile("builds", name);
const existing = (name?: string): string | undefined =>
    name && existsSync(path.join(buildFolder(name), "index.html")) ? name : undefined;

/** The build the engine wants served, and the one to fall back to if that does not start. */
export function readPointer(): { build?: string; previous?: string } {
    if (!repo) return {};
    try {
        const { build, previous } = JSON.parse(read(stateFile("current.json")) ?? "{}");
        return { build: existing(build), previous: existing(previous) };
    } catch {
        return {};
    }
}

export const writePointer = (build: string): void =>
    writeFileSync(stateFile("current.json"), JSON.stringify({ build, previous: null }));

/** This app's version. Zero for a copy built from source. */
export const VERSION: string = JSON.parse(readFileSync(path.join(APP, "package.json"), "utf8")).version;
export const isRelease = VERSION !== "0.0.0";
export const isOlder = (version: string, than: string): boolean =>
    version.localeCompare(than, "en", { numeric: true }) < 0;

/** Whether the workshop's build is older than this app. Builds from before they said so are. */
export function workshopIsBehind(): boolean {
    const { build } = readPointer();
    return isRelease && !!build && isOlder(read(path.join(buildFolder(build), "release.txt")) ?? "0.0.0", VERSION);
}

/**
 * The folder to serve: the workshop's current build, else the one this app came with. After installing a newer app, that
 * one is used until the workshop, which has the user's own features, has caught up with it.
 */
export function currentBuild(): string | undefined {
    const { build } = readPointer();
    const inApp = path.join(APP, "web");
    const bundled = existsSync(path.join(inApp, "index.html")) ? inApp : undefined;
    return build && !(bundled && workshopIsBehind()) ? buildFolder(build) : bundled;
}

/** The environment for the engine and the setup, which find the tools the setup installed first. */
export function toolEnvironment(): NodeJS.ProcessEnv {
    const tools = path.join(PROFILE, "tools");
    // Windows' own programs are on the search path in WSL. Its Node.js and pnpm would build for Windows.
    const inherited = (process.env.PATH ?? "")
        .split(":")
        .filter((folder) => !(process.env.WSL_DISTRO_NAME && folder.startsWith("/mnt/")));
    const own = [path.join(tools, "node/bin"), path.join(tools, "pnpm/bin"), path.join(os.homedir(), ".local/bin")];
    return { ...process.env, PATH: [...own, ...inherited].join(":") };
}
