/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * The engine: a child process of the shell that runs agents, builds and git for the page. It reads one JSON request
 * per line, `{ id, method, params }`, and writes `{ id, result }`, `{ id, error }` or `{ event, data }` lines back.
 */

import { createInterface } from "node:readline";

import { Jobs, type RoomContext } from "./jobs.ts";
import { choose, listModels, type ModelChoice, readSettings, type Role } from "./models.ts";
import { draftRecipe } from "./recipes.ts";
import { readDiff, readRegistry } from "./registry.ts";
import { checkForUpdate } from "./update.ts";

const IDLE_EXIT_MS = 10 * 60 * 1000;

const send = (message: object): void => void process.stdout.write(JSON.stringify(message) + "\n");

const jobs = new Jobs((job) => send({ event: "job", data: job }));

const methods: Record<string, (params: any) => unknown> = {
    "jobs.list": () => jobs.list(),
    "jobs.summon": ({ text }: { text: string }) => jobs.summon(text),
    "jobs.reply": ({ id, text }: { id: string; text: string }) => jobs.reply(id, text),
    "jobs.provideRoom": ({ id, room }: { id: string; room: RoomContext }) => jobs.provideRoom(id, room),
    "jobs.stop": ({ id }: { id: string }) => jobs.stop(id),
    "jobs.dismiss": ({ id }: { id: string }) => jobs.dismiss(id),
    "jobs.addRecipe": ({ recipe }: { recipe: unknown }) => jobs.addRecipe(recipe),
    "jobs.settle": ({ id, use }: { id: string; use: boolean }) => jobs.settle(id, use === true),
    "recipes.draft": ({ id }: { id: string }) => draftRecipe(id),
    "models.read": () => readSettings(),
    "models.list": ({ provider }: { provider: string }) => listModels(provider),
    "models.choose": ({ role, choice }: { role: Role; choice: ModelChoice }) => choose(role, choice),
    "registry.read": () => readRegistry(),
    "registry.diff": ({ sha, path }: { sha: string; path: string }) => readDiff(sha, path),
    "registry.setInstalled": ({ id, installed }: { id: string; installed: boolean }) =>
        jobs.setInstalled(id, installed),
    "update.check": () => checkForUpdate(),
    "update.apply": ({ tag }: { tag: string }) => jobs.upgrade(tag),
    "release.apply": ({ version }: { version: string }) => jobs.takeRelease(version),
};

let pending = 0;
let shellGone = false;
let lastUsed = Date.now();

async function handle(line: string): Promise<void> {
    const { id, method, params } = JSON.parse(line);
    pending++;
    try {
        if (!Object.hasOwn(methods, method)) throw new Error(`Unknown method ${method}`);
        send({ id, result: (await methods[method](params ?? {})) ?? null });
    } catch (error) {
        send({ id, error: error instanceof Error ? error.message : String(error) });
    } finally {
        pending--;
        lastUsed = Date.now();
    }
}

createInterface({ input: process.stdin })
    .on("line", (line) => void handle(line))
    // Closing the client mid-build must not leave half a feature in the checkout, so finish first.
    .on("close", () => (shellGone = true));
process.stdout.on("error", () => (shellGone = true));

setInterval(() => {
    const busy = pending > 0 || jobs.running;
    if (!busy && (shellGone || Date.now() - lastUsed > IDLE_EXIT_MS)) process.exit(0);
}, 1000);
