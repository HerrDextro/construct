/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { getAutoLaunch, setAutoLaunch } from "../linux/autolaunch.ts";

const PROGRAM = "/opt/construct/construct";

void describe("opening the Linux app at login", () => {
    const { XDG_CONFIG_HOME } = process.env;
    let config: string;
    const entry = (): string => path.join(config, "autostart/construct.desktop");

    beforeEach(() => {
        config = mkdtempSync(path.join(os.tmpdir(), "construct-test-"));
        process.env.XDG_CONFIG_HOME = config;
    });
    afterEach(() => {
        if (XDG_CONFIG_HOME === undefined) delete process.env.XDG_CONFIG_HOME;
        else process.env.XDG_CONFIG_HOME = XDG_CONFIG_HOME;
        rmSync(config, { recursive: true });
    });

    void it("is off until it is switched on", () => {
        assert.equal(getAutoLaunch(), "disabled");
        setAutoLaunch("disabled", PROGRAM);
        assert.equal(getAutoLaunch(), "disabled");
    });

    void it("remembers each choice", () => {
        for (const mode of ["enabled", "minimised", "disabled", "enabled"] as const) {
            setAutoLaunch(mode, PROGRAM);
            assert.equal(getAutoLaunch(), mode);
        }
    });

    void it("starts in the tray when minimised", () => {
        setAutoLaunch("minimised", PROGRAM);
        assert.ok(readFileSync(entry(), "utf8").includes(`Exec="${PROGRAM}" --background\n`));
    });

    void it("notices when it was switched off in the desktop's settings", () => {
        setAutoLaunch("enabled", PROGRAM);
        appendFileSync(entry(), "X-GNOME-Autostart-enabled=false\n");
        assert.equal(getAutoLaunch(), "disabled");
    });
});
