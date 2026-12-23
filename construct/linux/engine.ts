/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

import { loadKeys } from "./keys.ts";
import { getRepo, toolEnvironment } from "./paths.ts";

/**
 * The Node process that runs agents and builds. Started the first time the page asks for something, and it exits by
 * itself when idle, so it costs nothing while you are just chatting. Speaks one JSON message per line.
 */
export class Engine {
    private current?: Promise<ChildProcess>;
    private readonly onMessage: (message: object) => void;
    private readonly onExit: (reason?: string) => void;

    public constructor(onMessage: (message: object) => void, onExit: (reason?: string) => void) {
        this.onMessage = onMessage;
        this.onExit = onExit;
    }

    public async send(message: object): Promise<void> {
        this.current ??= this.start();
        try {
            (await this.current).stdin!.write(`${JSON.stringify(message)}\n`);
        } catch (error) {
            this.onExit((error as Error).message);
        }
    }

    /** Lets the running engine finish and exit, so that the next request starts one with the new keys. */
    public restart(): void {
        void this.current?.then((child) => child.stdin!.end()).catch(() => {});
        this.current = undefined;
    }

    private start(): Promise<ChildProcess> {
        const starting = this.launch();
        const forget = (): boolean => {
            const wasCurrent = this.current === starting;
            if (wasCurrent) this.current = undefined;
            return wasCurrent;
        };
        starting.then(
            (child) =>
                // One that was replaced and then finished its work has answered everything. Reporting it would make the
                // page give up on what it has already asked the new one.
                child.once("exit", (code) => {
                    if (forget() || code !== 0) this.onExit();
                }),
            forget,
        );
        return starting;
    }

    private async launch(): Promise<ChildProcess> {
        const repo = getRepo()!;
        const child = spawn("node", [path.join(repo, "construct/engine/main.ts")], {
            cwd: repo,
            stdio: ["pipe", "pipe", "inherit"],
            env: { ...toolEnvironment(), CONSTRUCT_KEYS: JSON.stringify(await loadKeys()) },
        });
        await new Promise((resolve, reject) => {
            child.once("spawn", resolve);
            child.once("error", reject);
        });
        child.stdin.on("error", () => {}); // it went away, which `exit` reports
        createInterface({ input: child.stdout }).on("line", (line) => {
            try {
                this.onMessage(JSON.parse(line));
            } catch {
                // not a message
            }
        });
        return child;
    }
}
