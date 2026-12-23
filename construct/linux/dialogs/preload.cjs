/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dialog", {
    /** Calls back with whatever the app sends: first what the dialog is about, then any news. */
    onData: (/** @type {(data: any) => void} */ callback) => ipcRenderer.on("data", (_event, data) => callback(data)),
    answer: (/** @type {unknown} */ answer) => ipcRenderer.send("answer", answer),
});
