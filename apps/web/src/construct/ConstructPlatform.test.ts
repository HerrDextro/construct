// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Room } from "matrix-js-sdk/src/matrix";
import { afterEach, describe, expect, it, vi } from "vitest";

import ToastStore from "../stores/ToastStore";
import { agents } from "./agents";
import { ConstructPlatform } from "./ConstructPlatform";
import { host } from "./host";
import { type AppUpdate } from "./protocol";

/** Stands in for the message the app sends. */
const report = (data: AppUpdate): void => host["receive"]({ event: "update", data });

describe("ConstructPlatform", () => {
    let platform: ConstructPlatform | undefined;

    const create = (): ConstructPlatform => {
        const serviceWorker = { addEventListener: vi.fn(), register: async () => ({ update: async () => {} }) };
        vi.stubGlobal("navigator", { ...navigator, userAgent: "", serviceWorker });
        return (platform = new ConstructPlatform());
    };

    afterEach(() => {
        platform?.destroy();
        host["listeners"].clear();
        ToastStore.sharedInstance().reset();
        localStorage.clear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("signs in as a desktop app, which may return to an address on this PC", async () => {
        const metadata = await create().getOAuthClientMetadata();
        expect(metadata.application_type).toBe("native");
        expect(metadata.redirect_uris?.[0]).toMatch(/^http:\/\/localhost/);
    });

    it("offers to open at login once the app has said that it can", async () => {
        const tellShell = vi.spyOn(host, "tellShell");
        const created = create();
        expect(tellShell).toHaveBeenCalledWith("getAutoLaunch");
        expect(created.supportsSetting("Electron.autoLaunch")).toBe(false);

        host["receive"]({ event: "auto-launch", data: "minimised" });
        await created.initialised;
        expect(created.supportsSetting("Electron.autoLaunch")).toBe(true);
        expect(created.supportsSetting("Electron.alwaysShowMenuBar")).toBe(false);
        expect(await created.getSettingValue()).toBe("minimised");

        await created.setSettingValue("Electron.autoLaunch", "disabled");
        expect(tellShell).toHaveBeenLastCalledWith("setAutoLaunch", { mode: "disabled" });
    });

    it("opens the window when a notification is clicked", () => {
        const notification = new EventTarget();
        vi.stubGlobal(
            "Notification",
            vi.fn(function () {
                return notification;
            }),
        );
        const tellShell = vi.spyOn(host, "tellShell");
        create().displayNotification("Neo", "Wake up", null, { roomId: "!room:example.org" } as Room);
        expect(tellShell).not.toHaveBeenCalledWith("reveal");
        notification.dispatchEvent(new Event("click"));
        expect(tellShell).toHaveBeenCalledWith("reveal");
    });

    it("offers a downloaded update until it is put off", () => {
        const toasts = (): string[] =>
            ToastStore.sharedInstance()
                .getToasts()
                .map((toast) => toast.key);
        const ready: AppUpdate = { status: "ready", current: "1.0.0", version: "1.1.0", notes: "New things" };
        create();
        report({ status: "downloading", current: "1.0.0", version: "1.1.0" });
        expect(toasts()).toEqual([]);
        report(ready);
        expect(toasts()).toEqual(["update"]);
        platform!.deferUpdate("1.1.0");
        report(ready);
        expect(toasts()).toEqual([]);
    });

    it("only installs once the user's own features are on the new version", async () => {
        const tellShell = vi.spyOn(host, "tellShell").mockReturnValue();
        const takeRelease = vi.spyOn(agents, "takeRelease").mockResolvedValue(false);
        create();
        report({ status: "ready", current: "1.0.0", version: "1.1.0" });
        await platform!.installUpdate();
        expect(takeRelease).toHaveBeenCalledWith("1.1.0");
        expect(tellShell).not.toHaveBeenCalledWith("installUpdate", expect.anything());
        takeRelease.mockResolvedValue(true);
        await platform!.installUpdate();
        expect(tellShell).toHaveBeenCalledWith("installUpdate", { unattended: false });
    });

    it("leaves copies built from source to whoever builds them", async () => {
        create();
        report({ status: "unsupported", current: "0.0.0" });
        expect(await platform!.canSelfUpdate()).toBe(false);
        report({ status: "none", current: "1.0.0" });
        expect(await platform!.canSelfUpdate()).toBe(true);
        expect(await platform!.getAppVersion()).toMatch(/^1\.0\.0, on Element /);
    });
});
