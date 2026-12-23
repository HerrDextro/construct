/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type OAuthRegistrationRequest } from "matrix-js-sdk/src/matrix";

import { UpdateCheckStatus } from "../BasePlatform";
import dis from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { type ActionPayload } from "../dispatcher/payloads";
import { type CheckUpdatesPayload } from "../dispatcher/payloads/CheckUpdatesPayload";
import { showToast as showUpdateToast } from "../toasts/UpdateToast";
import WebPlatform from "../vector/platform/WebPlatform";
import { host } from "./host";
import { type AppUpdate } from "./protocol";
import { updates } from "./updates";

const CHECK_STATUS: Partial<Record<AppUpdate["status"], UpdateCheckStatus>> = {
    checking: UpdateCheckStatus.Checking,
    none: UpdateCheckStatus.NotAvailable,
    downloading: UpdateCheckStatus.Downloading,
    ready: UpdateCheckStatus.Ready,
    error: UpdateCheckStatus.Error,
};

/** What differs from Element in a browser when the client runs inside the Construct app. */
export class ConstructPlatform extends WebPlatform {
    public constructor() {
        super();
        host.on("update", (update) => this.onUpdate(update));
    }

    private get update(): AppUpdate | undefined {
        return updates.getSnapshot().update;
    }

    /** Homeservers only let desktop apps, not websites, send people back to an address on their own PC after signing in. */
    public async getOAuthClientMetadata(): Promise<OAuthRegistrationRequest> {
        return { ...(await super.getOAuthClientMetadata()), application_type: "native" };
    }

    /** The name of this session in the user's list of devices. */
    public getDefaultDeviceDisplayName(): string {
        return navigator.userAgent.includes("Linux") ? "Construct on Linux" : "Construct on Windows";
    }

    public async getAppVersion(): Promise<string> {
        const element = `Element ${await super.getAppVersion()}`;
        if (!this.update) return element;
        return this.update.status === "unsupported"
            ? `from source, on ${element}`
            : `${this.update.current}, on ${element}`;
    }

    /** The app looks for updates itself. It answers with where it had got to, which matters after a reload. */
    public startUpdater(): void {
        host.tellShell("startUpdater");
    }

    /** False for a copy built from source, which is updated by whoever builds it. */
    public async canSelfUpdate(): Promise<boolean> {
        return this.update !== undefined && this.update.status !== "unsupported";
    }

    public startUpdateCheck(): void {
        super.startUpdateCheck();
        updates.check();
    }

    public installUpdate(): Promise<void> {
        return updates.install();
    }

    /** A page can't open its own window when that is hidden in the tray, so clicking a notification asks the app to. */
    public displayNotification(...args: Parameters<WebPlatform["displayNotification"]>): Notification {
        const notification = super.displayNotification(...args);
        notification.addEventListener("click", () => host.tellShell("reveal"));
        return notification;
    }

    protected onAction(payload: ActionPayload): void {
        super.onAction(payload);
        if (payload.action !== Action.ClientStarted) return;
        this.offerUpdate(); // again, because signing in clears all toasts just before this
        updates.onSignedIn();
    }

    private onUpdate(update: AppUpdate): void {
        updates.receive(update);
        const status = CHECK_STATUS[update.status];
        if (status) dis.dispatch<CheckUpdatesPayload>({ action: Action.CheckUpdates, status, detail: update.detail });
        this.offerUpdate();
    }

    private offerUpdate(): void {
        const { status, current, version, notes } = this.update ?? {};
        if (status !== "ready" || !version || !this.shouldShowUpdate(version) || updates.shouldInstall()) return;
        // Without notes Element would list its own changes instead, between versions that are not its own.
        showUpdateToast(current!, version, notes?.trim() || `Construct ${version}`);
    }
}
