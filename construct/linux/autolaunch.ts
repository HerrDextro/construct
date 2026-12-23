/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Whether Construct opens when the user logs in. The values are those of Element's own setting for this. */
export type AutoLaunch = "enabled" | "minimised" | "disabled";

const file = (): string =>
    path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "autostart/construct.desktop");

export function getAutoLaunch(): AutoLaunch {
    try {
        const entry = readFileSync(file(), "utf8");
        // This is how desktops' own settings switch it off.
        if (/^(Hidden=true|X-GNOME-Autostart-enabled=false)$/m.test(entry)) return "disabled";
        return /^Exec=.* --background$/m.test(entry) ? "minimised" : "enabled";
    } catch {
        return "disabled";
    }
}

export function setAutoLaunch(mode: AutoLaunch, program: string): void {
    if (mode !== "enabled" && mode !== "minimised") {
        rmSync(file(), { force: true });
        return;
    }
    mkdirSync(path.dirname(file()), { recursive: true });
    // With TryExec, desktops ignore this file once Construct is uninstalled, which can't delete it from people's homes.
    const lines = [
        "[Desktop Entry]",
        "Type=Application",
        "Name=Construct",
        "Icon=construct",
        `TryExec=${program}`,
        `Exec="${program}"${mode === "minimised" ? " --background" : ""}`,
    ];
    writeFileSync(file(), `${lines.join("\n")}\n`);
}
