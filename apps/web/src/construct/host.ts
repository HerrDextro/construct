/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type AppUpdate, type Job, type Methods } from "./protocol";

/** The message channel a page has inside the Construct app. Absent in a normal browser. */
interface AppChannel {
    postMessage(message: unknown): void;
    addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

/** The values of Element's setting `Electron.autoLaunch`. */
export type AutoLaunch = "enabled" | "minimised" | "disabled";

interface HostEvents {
    /** An agent's state changed. */
    "job": Job;
    /** The engine stopped, so anything it was asked is lost. */
    "engine-exit": string | undefined;
    /** Only the client is installed, not the source and tools agents need. */
    "engine-missing": undefined;
    "key-saved": undefined;
    /** Whether the app opens when the user logs in, as it was asked or was just told. */
    "auto-launch": AutoLaunch;
    "update": AppUpdate;
}

type ShellAction =
    | "ready"
    | "reload"
    | "setup"
    | "startUpdater"
    | "checkForUpdate"
    | "installUpdate"
    | "reveal"
    | "getAutoLaunch"
    | "setAutoLaunch";

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void };

/** WebView2 provides the channel on Windows, and construct/linux/preload.cjs on Linux. */
const findChannel = (): AppChannel | undefined => {
    const { chrome, constructShell } = window as { chrome?: { webview?: AppChannel }; constructShell?: AppChannel };
    return chrome?.webview ?? constructShell;
};

/** Thrown when there is no workshop on this PC yet. */
export class WorkshopMissingError extends Error {
    public constructor() {
        super("Agents need a one-time setup before they can work on this PC.");
    }
}

/** Talks to the app this page runs in: its window, and through it the engine that runs agents and builds. */
class Host {
    private readonly channel?: AppChannel = findChannel();
    private readonly pending = new Map<number, Pending>();
    private readonly listeners = new Map<string, Set<(data: any) => void>>();
    private nextId = 1;

    public constructor() {
        this.channel?.addEventListener("message", ({ data }) => this.receive(data));
    }

    /** Whether this is the Construct app rather than the client opened in a normal browser. */
    public get available(): boolean {
        return this.channel !== undefined;
    }

    /** Asks the engine for something. */
    public call<M extends keyof Methods>(
        method: M,
        ...[params]: Methods[M]["params"] extends undefined ? [] : [Methods[M]["params"]]
    ): Promise<Methods[M]["result"]> {
        const { channel } = this;
        if (!channel) return Promise.reject(new Error("This only works in the Construct app."));
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            channel.postMessage({ id, method, params });
        });
    }

    /** Tells the window itself to do something. */
    public tellShell(action: ShellAction, params?: object): void {
        this.channel?.postMessage({ method: `shell.${action}`, params });
    }

    /** Has the window ask the user for a provider's key, or forget it. The key itself never comes to this page. */
    public changeKey(action: "askForKey" | "forgetKey", provider: string): void {
        this.channel?.postMessage({ method: `shell.${action}`, params: { provider } });
    }

    /** Listens for an event. Returns a function that stops listening. */
    public on<E extends keyof HostEvents>(event: E, listener: (data: HostEvents[E]) => void): () => void {
        const listeners = this.listeners.get(event) ?? new Set();
        this.listeners.set(event, listeners.add(listener));
        return () => listeners.delete(listener);
    }

    private receive(message: { id?: number; result?: unknown; error?: string; event?: string; data?: unknown }): void {
        if (message.event) {
            if (message.event === "engine-exit") this.failAll(new Error("The agent engine stopped. Try again."));
            if (message.event === "engine-missing") this.failAll(new WorkshopMissingError());
            this.listeners.get(message.event)?.forEach((listener) => listener(message.data));
            return;
        }
        const pending = this.pending.get(message.id!);
        this.pending.delete(message.id!);
        if (message.error !== undefined) pending?.reject(new Error(message.error));
        else pending?.resolve(message.result);
    }

    private failAll(error: Error): void {
        this.pending.forEach(({ reject }) => reject(error));
        this.pending.clear();
    }
}

export const host = new Host();
