// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SDKContextClass } from "../contexts/SDKContextClass";
import { agents } from "./agents";
import { host } from "./host";
import { type AppUpdate } from "./protocol";
import { Updates } from "./updates";

const READY: AppUpdate = { status: "ready", current: "1.0.0", version: "1.1.0" };
const MINUTE = 60 * 1000;

describe("Updates", () => {
    let updates: Updates;
    const tellShell = vi.spyOn(host, "tellShell");
    const takeRelease = vi.spyOn(agents, "takeRelease");
    const calls = vi.fn();

    beforeEach(() => {
        vi.useFakeTimers();
        localStorage.clear();
        tellShell.mockReset();
        takeRelease.mockReset().mockResolvedValue(true);
        calls.mockReset().mockReturnValue([]);
        vi.spyOn(SDKContextClass.instance, "legacyCallHandler", "get").mockReturnValue({
            getAllActiveCalls: calls,
        } as unknown as SDKContextClass["legacyCallHandler"]);
        updates = new Updates();
    });

    afterEach(() => {
        updates.setAutomatic(false);
        vi.useRealTimers();
    });

    const pass = async (minutes: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(minutes * MINUTE);
        await vi.dynamicImportSettled();
        await vi.advanceTimersByTimeAsync(0);
    };

    it("never installs by itself unless asked to", async () => {
        updates.receive(READY);
        await pass(60);
        expect(tellShell).not.toHaveBeenCalled();
    });

    it("installs once nobody has touched the window for a while", async () => {
        updates.setAutomatic(true);
        updates.receive(READY);
        await pass(8);
        document.dispatchEvent(new Event("keydown"));
        await pass(8);
        expect(tellShell).not.toHaveBeenCalled();
        await pass(4);
        expect(tellShell).toHaveBeenCalledExactlyOnceWith("installUpdate", { unattended: true });
    });

    it("waits for a call to end", async () => {
        calls.mockReturnValue([{}]);
        updates.setAutomatic(true);
        updates.receive(READY);
        await pass(30);
        expect(tellShell).not.toHaveBeenCalled();
        calls.mockReturnValue([]);
        await pass(2);
        expect(tellShell).toHaveBeenCalledTimes(1);
    });

    it("does not keep trying when the user's own features could not come along", async () => {
        takeRelease.mockResolvedValue(false);
        updates.setAutomatic(true);
        updates.receive(READY);
        await pass(60);
        expect(takeRelease).toHaveBeenCalledTimes(1);
        expect(tellShell).not.toHaveBeenCalled();
        expect(updates.shouldInstall()).toBe(false); // so it is offered instead
    });

    it("leaves it to the user when a password is needed", async () => {
        updates.setAutomatic(true);
        updates.receive({ ...READY, needsPassword: true });
        await pass(60);
        expect(tellShell).not.toHaveBeenCalled();
    });

    it("brings the user's own features along once, when the app was updated by hand", async () => {
        const behind: AppUpdate = { status: "none", current: "1.2.0", workshopIsBehind: true };
        updates.receive(behind);
        await pass(0);
        expect(takeRelease).not.toHaveBeenCalled(); // not signed in yet
        updates.onSignedIn();
        updates.receive(behind);
        await pass(0);
        expect(takeRelease).toHaveBeenCalledExactlyOnceWith("1.2.0");
        expect(tellShell).not.toHaveBeenCalled();
    });

    it("remembers the choice", () => {
        updates.setAutomatic(true);
        expect(new Updates().getSnapshot().automatic).toBe(true);
    });
});
