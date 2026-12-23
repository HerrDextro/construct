/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { type BrowserWindow, safeStorage } from "electron";

import { ask } from "./dialogs.ts";
import { getRepo, PROFILE } from "./paths.ts";

/*
 * The user's keys for the services that run models. They are typed into a window of their own and never reach the web
 * page, nor anything that might ever get to run in it. The address of another service is asked here too: a page that
 * could change it could have the key sent anywhere.
 */

interface Provider {
    id: string;
    name: string;
    url?: string;
    keysPage?: string;
}

/** As the engine wants them. */
type Keys = Record<string, { key?: string; url?: string }>;

const FILE = path.join(PROFILE, "keys.json");

/**
 * Whether this desktop has a keyring. Without one, Chromium encrypts with a password that everybody knows and says so
 * only in how the result starts. That protects nothing, so then it is left to the permissions of the file.
 */
async function hasKeyring(): Promise<boolean> {
    try {
        const sample = await safeStorage.encryptStringAsync("sample");
        return sample.toString("latin1", 0, 3) !== "v10";
    } catch {
        return false;
    }
}

export async function loadKeys(): Promise<Keys> {
    try {
        const { encrypted, plain } = JSON.parse(await readFile(FILE, "utf8"));
        if (!encrypted) return plain ?? {};
        return JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(encrypted, "base64"))).result);
    } catch {
        return {}; // none saved, or the keyring that locked them is gone
    }
}

async function saveKeys(keys: Keys): Promise<void> {
    const content = (await hasKeyring())
        ? { encrypted: (await safeStorage.encryptStringAsync(JSON.stringify(keys))).toString("base64") }
        : { plain: keys };
    await mkdir(PROFILE, { recursive: true });
    await writeFile(FILE, JSON.stringify(content), { mode: 0o600 });
}

export async function forgetKey(id: string): Promise<void> {
    const { [id]: _, ...others } = await loadKeys();
    await saveKeys(others);
}

/** Keys may only travel encrypted, except to a program on this PC. */
function isAddress(text: string): boolean {
    const url = URL.parse(text);
    if (!url || url.username || url.password || url.search) return false;
    return (
        url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    );
}

/** Asks for the key of one provider. Resolves to whether one was saved. */
export async function askForKey(owner: BrowserWindow, id: string): Promise<boolean> {
    const repo = getRepo();
    if (!repo) return false;
    const providers: Provider[] = JSON.parse(await readFile(path.join(repo, "construct/providers.json"), "utf8"));
    const provider = providers.find((each) => each.id === id);
    if (!provider) return false;

    const keys = await loadKeys();
    const custom = !provider.url;
    const answer = await ask<{ key: string; url?: string }>(owner, "key", {
        title: custom ? "Use another service" : `Add your key for ${provider.name}`,
        height: custom ? 400 : 310,
        name: provider.name,
        keysPage: provider.keysPage,
        url: custom ? (keys[id]?.url ?? "https://") : undefined,
        keyring: await hasKeyring(),
    });
    const key = answer?.key.trim();
    const url = answer?.url?.trim().replace(/\/+$/, "");
    if (!answer || (custom ? !isAddress(url ?? "") : !key)) return false;
    await saveKeys({ ...keys, [id]: { ...(key ? { key } : {}), ...(custom ? { url } : {}) } });
    return true;
}
