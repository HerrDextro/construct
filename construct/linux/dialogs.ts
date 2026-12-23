/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import path from "node:path";
import { BrowserWindow, ipcMain, shell } from "electron";

import { APP, ICON } from "./paths.ts";

interface DialogData {
    title: string;
    height: number;
    /** For something that takes long: the client can be used meanwhile. */
    apart?: boolean;
    [key: string]: unknown;
}

/** One of the small windows in the `dialogs` folder, which the web page has no part in. */
export function openDialog(owner: BrowserWindow, name: string, data: DialogData): BrowserWindow {
    const dialog = new BrowserWindow({
        ...(data.apart ? {} : { parent: owner, modal: true }),
        title: data.title,
        width: 500,
        height: data.height,
        useContentSize: true,
        resizable: false,
        minimizable: data.apart ?? false,
        maximizable: false,
        autoHideMenuBar: true,
        icon: ICON,
        webPreferences: {
            preload: path.join(APP, "dialogs/preload.cjs"),
            partition: "dialogs", // nothing in common with the client, and gone when the app closes
        },
    });
    dialog.removeMenu();
    dialog.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith("https://")) void shell.openExternal(url);
        return { action: "deny" };
    });
    dialog.webContents.on("will-navigate", (event) => event.preventDefault());
    dialog.webContents.once("did-finish-load", () => dialog.webContents.send("data", data));
    void dialog.loadFile(path.join(APP, "dialogs", `${name}.html`));
    return dialog;
}

/** Opens a dialog and resolves to its answer, or to undefined if it was closed. */
export function ask<T>(owner: BrowserWindow, name: string, data: DialogData): Promise<T | undefined> {
    const dialog = openDialog(owner, name, data);
    return new Promise((resolve) => {
        const onAnswer = (event: Electron.IpcMainEvent, answer: T): void => {
            if (event.sender !== dialog.webContents) return;
            resolve(answer);
            dialog.close();
        };
        ipcMain.on("answer", onAnswer);
        dialog.once("closed", () => {
            ipcMain.off("answer", onAnswer);
            resolve(undefined);
        });
    });
}
