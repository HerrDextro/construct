/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

const { contextBridge, ipcRenderer } = require("electron");

// The same channel that WebView2 gives the page on Windows. Other sites are shown in this window while signing in, and
// the app ignores whatever they send, but they have no need to see it either.
if (location.hostname === "localhost") {
    contextBridge.exposeInMainWorld("constructShell", {
        postMessage: (/** @type {unknown} */ message) => ipcRenderer.send("message", message),
        addEventListener: (/** @type {string} */ _type, /** @type {(event: { data: unknown }) => void} */ listener) =>
            ipcRenderer.on("message", (_event, data) => listener({ data })),
    });
}
