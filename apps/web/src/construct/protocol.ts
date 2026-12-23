/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * What the page and the engine say to each other. The engine's side is construct/engine, which is a separate program
 * and does not share these types: keep the two in step.
 */

import { type Recipe } from "./recipes/recipe";

export interface JobMessage {
    from: "you" | "agent";
    text: string;
}

/** One summoned agent. */
export interface Job {
    id: string;
    kind: "deciding" | "chat" | "build";
    title: string;
    status: "running" | "needs-room" | "waiting" | "done" | "failed" | "stopped";
    step?: string;
    messages: JobMessage[];
    needsReload?: boolean;
    needsKey?: boolean;
    featureId?: string;
    /** Set when it builds a recipe. */
    recipe?: Recipe;
    /** Set while it waits for the user to say whether these are all right. */
    concerns?: string[];
    startedAt: number;
}

export interface FileChange {
    path: string;
    added: number;
    removed: number;
}

export interface Change {
    sha: string;
    date: string;
    subject: string;
    files: FileChange[];
}

export interface RegistryEntry {
    id: string;
    kind: "feature" | "core" | "loose";
    name: string;
    summary: string;
    prompt?: string;
    recipe?: string;
    state: "active" | "removed";
    changes: Change[];
}

export interface Registry {
    base: { tag: string; date: string };
    head: string;
    entries: RegistryEntry[];
    totals: { files: number; added: number; removed: number };
}

export interface UpdateCheck {
    current: string;
    latest: string | null;
    conflicts: { path: string; features: string[] }[];
    notes: string[];
}

/** `chat` answers questions and checks things. `build` changes the client. */
export type Role = "chat" | "build";

export interface ModelChoice {
    provider: string;
    model: string;
    effort?: string;
}

export interface ModelSettings {
    providers: { id: string; name: string; ready: boolean; needsKey: boolean; url?: string }[];
    roles: Record<Role, ModelChoice>;
}

/** How the app itself, rather than its engine, is doing with finding a newer release. */
export interface AppUpdate {
    /** `idle`: not looked yet. `unsupported`: a copy built from source. `ready`: downloaded. */
    status: "idle" | "unsupported" | "checking" | "none" | "downloading" | "ready" | "error";
    current: string;
    version?: string;
    notes?: string;
    detail?: string;
    /** Installing asks for the password of the PC, so it cannot happen while nobody is there. */
    needsPassword?: boolean;
    /** The app is newer than the copy with the user's own features, so it shows the client it came with instead. */
    workshopIsBehind?: boolean;
}

export interface RoomContext {
    roomName: string;
    messages: { sender: string; time: string; body: string }[];
}

/** Every request the page can make, with its parameters and result. */
export interface Methods {
    "jobs.list": { params: undefined; result: Job[] };
    "jobs.summon": { params: { text: string }; result: Job };
    "jobs.reply": { params: { id: string; text: string }; result: null };
    "jobs.provideRoom": { params: { id: string; room: RoomContext }; result: null };
    "jobs.stop": { params: { id: string }; result: null };
    "jobs.dismiss": { params: { id: string }; result: null };
    "jobs.addRecipe": { params: { recipe: Recipe }; result: Job };
    "jobs.settle": { params: { id: string; use: boolean }; result: null };
    "recipes.draft": { params: { id: string }; result: { description: string; text: string } };
    "models.read": { params: undefined; result: ModelSettings };
    "models.list": { params: { provider: string }; result: string[] };
    "models.choose": { params: { role: Role; choice: ModelChoice }; result: ModelSettings };
    "registry.read": { params: undefined; result: Registry };
    "registry.diff": { params: { sha: string; path: string }; result: string };
    "registry.setInstalled": { params: { id: string; installed: boolean }; result: null };
    "update.check": { params: undefined; result: UpdateCheck };
    "update.apply": { params: { tag: string }; result: Job };
    /** Null when the workshop already has everything in that release. */
    "release.apply": { params: { version: string }; result: Job | null };
}
