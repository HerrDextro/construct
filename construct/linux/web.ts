/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    app,
    type BrowserWindow,
    clipboard,
    desktopCapturer,
    dialog,
    Menu,
    type MenuItemConstructorOptions,
    type Session,
    shell,
    type WebContents,
} from "electron";

import { ask } from "./dialogs.ts";

/*
 * What a browser would do around a page: permissions, links that open elsewhere, the menu under the right mouse button
 * and choosing what to share of the screen. WebView2 brings all this along on Windows, Electron does not.
 */

/** What our own page gets without asking, as a desktop client needs it. */
const OURS = new Set([
    "notifications",
    "media",
    "display-capture",
    "clipboard-read",
    "clipboard-sanitized-write",
    "fullscreen",
    "speaker-selection",
    "persistent-storage",
    "screen-wake-lock",
    "local-network",
    "local-network-access",
    "loopback-network",
]);
/** What widgets and sign-in pages get without asking: nothing that tells them anything about the user. */
const ANYONES = new Set(["fullscreen", "clipboard-sanitized-write"]);

/** Decides what pages may do. Widgets that want the camera or microphone need the user's word for it. */
export function setUpPermissions(session: Session, origin: string, window: BrowserWindow): void {
    /** Sites that may use the camera or microphone until Construct is closed. */
    const allowed = new Set<string>();
    const originOf = (url: string): string => URL.parse(url)?.origin ?? "";

    session.setPermissionCheckHandler((_contents, permission, requester) => {
        const site = originOf(requester);
        if (site === origin) return OURS.has(permission);
        return ANYONES.has(permission) || (permission === "media" && allowed.has(site));
    });
    session.setPermissionRequestHandler(async (_contents, permission, callback, { requestingUrl }) => {
        const site = originOf(requestingUrl);
        if (site === origin) return callback(OURS.has(permission));
        if (permission !== "media" || !site.startsWith("https://")) return callback(ANYONES.has(permission));
        if (!allowed.has(site)) {
            const { response } = await dialog.showMessageBox(window, {
                type: "question",
                message: `Let ${new URL(site).host} use your camera and microphone?`,
                detail: "This lasts until you quit Construct.",
                buttons: ["Allow", "Don't allow"],
                defaultId: 1,
                cancelId: 1,
            });
            if (response === 0) allowed.add(site);
        }
        callback(allowed.has(site));
    });

    session.setDisplayMediaRequestHandler(async (_request, callback) => {
        try {
            const sources = await desktopCapturer.getSources({
                types: ["screen", "window"],
                thumbnailSize: { width: 420, height: 240 },
            });
            // Wayland's own dialog has already asked, and only what was chosen there is in the list.
            const chosen =
                process.env.XDG_SESSION_TYPE === "wayland" && sources.length === 1
                    ? sources[0].id
                    : await ask<string>(window, "screen", {
                          title: "Share your screen",
                          height: 480,
                          sources: sources.map(({ id, name, thumbnail }) => ({
                              id,
                              name,
                              picture: thumbnail.toDataURL(),
                          })),
                      });
            const video = sources.find(({ id }) => id === chosen);
            callback(video ? { video } : null);
        } catch {
            callback(null); // nothing can be shared here, or the page is gone
        }
    });
}

/** Opens links in the user's browser, and only our own popups in windows of our own. */
export function setUpLinks(contents: WebContents, origin: string): void {
    contents.setWindowOpenHandler(({ url }) => {
        const target = URL.parse(url);
        if (target?.origin === origin || target?.protocol === "blob:" || target?.protocol === "about:") {
            return {
                action: "allow",
                overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { preload: undefined } },
            };
        }
        if (target && ["https:", "http:", "mailto:"].includes(target.protocol)) void shell.openExternal(target.href);
        return { action: "deny" };
    });
    // Signing in may lead to any website, but nothing leads to a file on this PC.
    contents.on("will-navigate", (event) => {
        if (!/^(https?|blob):/.test(event.url)) event.preventDefault();
    });
}

/** The menu for whatever Element has none of its own for: text, links and pictures. */
export function setUpContextMenu(contents: WebContents): void {
    contents.on("context-menu", (_event, on) => {
        const groups: MenuItemConstructorOptions[][] = [[], [], [], []];
        const [spelling, links, pictures, editing] = groups;
        if (on.misspelledWord) {
            for (const word of on.dictionarySuggestions) {
                spelling.push({ label: word, click: () => contents.replaceMisspelling(word) });
            }
            spelling.push({
                label: "Add to dictionary",
                click: () => contents.session.addWordToSpellCheckerDictionary(on.misspelledWord),
            });
        }
        if (/^(https?|mailto):/.test(on.linkURL)) {
            links.push(
                { label: "Open link", click: () => void shell.openExternal(on.linkURL) },
                { label: "Copy link", click: () => clipboard.writeText(on.linkURL.replace(/^mailto:/, "")) },
            );
        }
        if (on.mediaType === "image" && on.hasImageContents) {
            pictures.push(
                { label: "Copy picture", click: () => contents.copyImageAt(on.x, on.y) },
                { label: "Save picture as…", click: () => contents.downloadURL(on.srcURL) },
            );
        }
        if (on.isEditable) {
            editing.push(
                { role: "undo", enabled: on.editFlags.canUndo },
                { role: "redo", enabled: on.editFlags.canRedo },
                { type: "separator" },
                { role: "cut", enabled: on.editFlags.canCut },
                { role: "copy", enabled: on.editFlags.canCopy },
                { role: "paste", enabled: on.editFlags.canPaste },
                { role: "pasteAndMatchStyle", label: "Paste without formatting", enabled: on.editFlags.canPaste },
                { role: "selectAll", enabled: on.editFlags.canSelectAll },
            );
        } else if (on.selectionText.trim()) {
            editing.push({ role: "copy" });
        }
        const template = groups
            .filter((group) => group.length > 0)
            .flatMap((group, index) => (index ? [{ type: "separator" } as const, ...group] : group));
        if (template.length) Menu.buildFromTemplate(template).popup();
    });
}

/** Websites get the same description of this browser as from Chrome. Some refuse to sign people in to anything else. */
export const hideFromSites = (): void => {
    app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|construct)\/\S+/gi, "");
};
