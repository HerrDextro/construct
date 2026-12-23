/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";

import { host } from "./host";
import { type AppUpdate } from "./protocol";

const STORAGE_KEY = "construct_auto_update";
/** Installing closes the window for a moment, so that waits until nobody has touched it for this long. */
const AWAY_MS = 10 * 60 * 1000;
const LOOK_EVERY_MS = 60 * 1000;

export interface UpdatesSnapshot {
    /** What the app last said. Absent until it has, and outside the app. */
    update?: AppUpdate;
    /** Whether updates install by themselves. */
    automatic: boolean;
    installing: boolean;
}

/** Newer releases of Construct: how far the app is with getting one, and installing it. */
export class Updates {
    private snapshot: UpdatesSnapshot = { automatic: localStorage.getItem(STORAGE_KEY) === "on", installing: false };
    private readonly listeners = new Set<() => void>();
    private timer?: number;
    private lastTouched = Date.now();
    /** The version that was tried without being asked. Not tried again, as whatever stopped it needs the user. */
    private tried?: string;
    private isSignedIn = false;
    private isCatchingUp = false;

    public getSnapshot = (): UpdatesSnapshot => this.snapshot;

    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /** Takes in what the app reports. */
    public receive(update: AppUpdate): void {
        this.set({ update });
        this.wait();
        void this.catchUp();
    }

    /** Says that the user is signed in. What agents do shows up in a corner, where it would be in the way before. */
    public onSignedIn(): void {
        this.isSignedIn = true;
        void this.catchUp();
    }

    /** Brings the user's own features to the version of the app, if someone installed that by hand. */
    private async catchUp(): Promise<void> {
        const { update } = this.snapshot;
        if (!update?.workshopIsBehind || !this.isSignedIn || this.isCatchingUp) return;
        this.isCatchingUp = true; // once is enough: if it fails, the agent's card says why, and a restart tries again
        const { agents } = await import("./agents");
        await agents.takeRelease(update.current);
    }

    public check(): void {
        host.tellShell("checkForUpdate");
    }

    public setAutomatic(automatic: boolean): void {
        this.tried = undefined;
        this.set({ automatic });
        this.save();
        this.wait();
    }

    /** Writes the choice to storage. Needed after Element clears it, which it does on every login and logout. */
    public save(): void {
        localStorage.setItem(STORAGE_KEY, this.snapshot.automatic ? "on" : "off");
    }

    /**
     * Installs the downloaded release, which restarts the app. Brings the workshop up to date first, if there is one,
     * so that the user's own features are kept.
     */
    public async install(unattended = false): Promise<void> {
        const { update, installing } = this.snapshot;
        if (update?.status !== "ready" || !update.version || installing) return;
        this.set({ installing: true });
        try {
            const { agents } = await import("./agents"); // the platform loads long before the rest of the app
            if (await agents.takeRelease(update.version)) host.tellShell("installUpdate", { unattended });
        } finally {
            this.set({ installing: false });
        }
    }

    /** Whether there is an update that may be installed without asking, at a moment when nobody is there. */
    public shouldInstall(): boolean {
        const { update, automatic } = this.snapshot;
        return automatic && update?.status === "ready" && !update.needsPassword && update.version !== this.tried;
    }

    /** Looks for a good moment, for as long as there is something to install. */
    private wait(): void {
        const events = ["pointerdown", "pointermove", "keydown", "wheel"];
        if (!this.shouldInstall()) {
            window.clearInterval(this.timer);
            this.timer = undefined;
            for (const event of events) document.removeEventListener(event, this.onTouched, true);
        } else if (!this.timer) {
            this.lastTouched = Date.now();
            for (const event of events)
                document.addEventListener(event, this.onTouched, { capture: true, passive: true });
            this.timer = window.setInterval(() => void this.installIfAway(), LOOK_EVERY_MS);
        }
    }

    private onTouched = (): void => {
        this.lastTouched = Date.now();
    };

    private async installIfAway(): Promise<void> {
        if (Date.now() - this.lastTouched < AWAY_MS || (await isBusy())) return;
        this.tried = this.snapshot.update?.version;
        this.wait();
        await this.install(true);
    }

    private set(change: Partial<UpdatesSnapshot>): void {
        this.snapshot = { ...this.snapshot, ...change };
        this.listeners.forEach((listener) => listener());
    }
}

/** Whether something is going on that a restart would cut off, even if nobody touches the window. */
async function isBusy(): Promise<boolean> {
    try {
        const [{ CallStore }, { SDKContextClass }, { agents }] = await Promise.all([
            import("../stores/CallStore"),
            import("../contexts/SDKContextClass"),
            import("./agents"),
        ]);
        return (
            CallStore.instance.connectedCalls.size > 0 ||
            SDKContextClass.instance.legacyCallHandler.getAllActiveCalls().length > 0 ||
            agents.getSnapshot().jobs.some(({ status }) => status === "running" || status === "needs-room")
        );
    } catch (error) {
        logger.warn("Could not tell whether it is a good moment to update", error);
        return true;
    }
}

export const updates = new Updates();
