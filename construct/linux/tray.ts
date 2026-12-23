/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFile } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { Menu, nativeImage, Tray } from "electron";

import { ICON } from "./paths.ts";

/** Whether this desktop shows tray icons. GNOME does not by itself, though Ubuntu adds it. */
async function desktopHasTray(): Promise<boolean> {
    try {
        const { stdout } = await promisify(execFile)("dbus-send", [
            "--session",
            "--print-reply",
            "--dest=org.freedesktop.DBus",
            "/org/freedesktop/DBus",
            "org.freedesktop.DBus.NameHasOwner",
            "string:org.kde.StatusNotifierWatcher",
        ]);
        return stdout.includes("boolean true");
    } catch {
        return false;
    }
}

/** Right after logging in, the desktop may still be starting its tray. */
export async function waitForTray(): Promise<void> {
    for (let second = 0; second < 15 && !(await desktopHasTray()); second++) await setTimeout(1000);
}

/** Puts Construct in the tray. Undefined if there is none, and then closing the window has to quit instead. */
export async function createTray(actions: Record<"open" | "goBack" | "quit", () => void>): Promise<Tray | undefined> {
    if (!(await desktopHasTray())) return undefined;
    const tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 }));
    tray.setToolTip("Construct");
    tray.setContextMenu(
        Menu.buildFromTemplate([
            { label: "Open Construct", click: actions.open },
            { label: "Go back to the previous build", click: actions.goBack },
            { label: "Quit", click: actions.quit },
        ]),
    );
    tray.on("click", actions.open);
    return tray;
}
