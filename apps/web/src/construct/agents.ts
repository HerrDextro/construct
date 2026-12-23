/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { ContentHelpers, EventType, type MatrixEvent } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { MatrixClientPeg } from "../MatrixClientPeg";
import { htmlSerializeFromMdIfNeeded } from "../editor/serialize";
import { host, WorkshopMissingError } from "./host";
import { type Job, type RoomContext } from "./protocol";
import { type Recipe } from "./recipes/recipe";

/** How much of a room an agent gets to read, and only when the question needs it. */
const CONTEXT_MESSAGES = 200;
const CONTEXT_MESSAGE_CHARS = 2000;

const OLD_WORKSHOP =
    "The features you built are on an older Construct, so they're not in use right now. You can bring them to this version, which takes a few minutes.";

/** Where an agent was summoned, and so where its answer can be posted. */
interface Origin {
    roomId: string;
    threadId: string | null;
}

/** A problem that stopped a summon before there was an agent to show it on. */
export interface Notice {
    text: string;
    setup: boolean;
    /** It was set up before, so that most of it is there already. */
    again?: boolean;
}

export interface AgentsSnapshot {
    /** Newest first. */
    jobs: readonly Job[];
    expanded: boolean;
    notice: Notice | null;
}

/** The agents summoned from this client, kept in step with the engine that runs them. */
class Agents {
    private snapshot: AgentsSnapshot = { jobs: [], expanded: false, notice: null };
    private readonly origins = new Map<string, Origin>();
    private readonly listeners = new Set<() => void>();

    /** Starts listening for agents, including ones that were already running before a reload. */
    public start(): void {
        host.on("job", (job) => this.receive(job));
        host.on("engine-exit", () => {
            const jobs = this.snapshot.jobs.map((job) =>
                job.status === "running" ? { ...job, status: "failed" as const, step: undefined } : job,
            );
            this.set({ jobs });
        });
        host.on("key-saved", () => this.retry());
        // A build that finished while the page was reloading into it needs no asking again.
        if (sessionStorage.getItem("construct_agents_open")) void this.restore();
    }

    public getSnapshot = (): AgentsSnapshot => this.snapshot;

    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    public summon(text: string, roomId: string, threadId: string | null): Promise<void> {
        return this.launch(async () => {
            const job = await host.call("jobs.summon", { text });
            this.origins.set(job.id, { roomId, threadId });
            return job;
        });
    }

    /** Has an agent build a feature someone else described. */
    public addRecipe(recipe: Recipe): Promise<void> {
        return this.launch(() => host.call("jobs.addRecipe", { recipe }));
    }

    /** Uses or throws away what is held back because of concerns. */
    public async settle(id: string, use: boolean): Promise<void> {
        await host.call("jobs.settle", { id, use });
    }

    /** Starts what stopped for lack of a key again, once there is one. */
    public retry(): void {
        const waiting = this.snapshot.jobs.find((job) => job.needsKey);
        if (!waiting) return;
        const { roomId, threadId } = this.origins.get(waiting.id) ?? { roomId: "", threadId: null };
        this.dismiss(waiting.id);
        if (waiting.recipe) void this.addRecipe(waiting.recipe);
        else void this.summon(waiting.messages[0].text, roomId, threadId);
    }

    public async upgrade(tag: string): Promise<void> {
        this.set({ expanded: true });
        this.receive(await host.call("update.apply", { tag }));
    }

    /**
     * Merges a release of Construct into the user's own copy of the source, on which their features are. Resolves to
     * whether the app can be updated now: also when there is no such copy, but not when merging failed.
     */
    public async takeRelease(version: string): Promise<boolean> {
        try {
            const job = await host.call("release.apply", { version });
            if (!job) return true;
            this.set({ expanded: true });
            this.receive(job);
            return await new Promise((resolve) => {
                const stop = host.on("job", ({ id, status }) => {
                    if (id !== job.id || status === "running") return;
                    stop();
                    resolve(status === "done");
                });
            });
        } catch (error) {
            if (error instanceof WorkshopMissingError) return true;
            // The very first version could not do this. The setup can.
            if (/unknown method/i.test((error as Error).message)) {
                this.set({ expanded: true, notice: { text: OLD_WORKSHOP, setup: true, again: true } });
                return false;
            }
            this.set({ expanded: true, notice: { text: (error as Error).message, setup: false } });
            return false;
        }
    }

    public async reply(id: string, text: string): Promise<void> {
        await host.call("jobs.reply", { id, text });
    }

    public async stop(id: string): Promise<void> {
        await host.call("jobs.stop", { id });
    }

    public dismiss(id: string): void {
        this.set({ jobs: this.snapshot.jobs.filter((job) => job.id !== id) });
        void host.call("jobs.dismiss", { id }).catch(() => {});
    }

    public setExpanded(expanded: boolean): void {
        this.set({ expanded });
    }

    public clearNotice(): void {
        this.set({ notice: null });
    }

    /** The name of the room an answer would be posted to, or null if there is no such room any more. */
    public destination(id: string): string | null {
        const origin = this.origins.get(id);
        return (origin && MatrixClientPeg.get()?.getRoom(origin.roomId)?.name) ?? null;
    }

    /** Posts an agent's answer to the room it was summoned from, as an ordinary message from the user. */
    public async post(id: string, text: string): Promise<void> {
        const { roomId, threadId } = this.origins.get(id)!;
        const html = htmlSerializeFromMdIfNeeded(text);
        const content = html ? ContentHelpers.makeHtmlMessage(text, html) : ContentHelpers.makeTextMessage(text);
        await MatrixClientPeg.safeGet().sendMessage(roomId, threadId, content);
    }

    /** Shows an agent from the moment it starts, or why there is none. */
    private async launch(start: () => Promise<Job>): Promise<void> {
        this.set({ expanded: true, notice: null });
        try {
            const job = await start();
            this.receive(this.find(job.id) ?? job); // news about it can arrive before the answer does
        } catch (error) {
            this.set({ notice: { text: (error as Error).message, setup: error instanceof WorkshopMissingError } });
        }
    }

    private async restore(): Promise<void> {
        const jobs = await host.call("jobs.list").catch(() => []);
        this.set({ jobs: jobs.filter((job) => job.status === "running" || job.status === "waiting").reverse() });
    }

    private find(id: string): Job | undefined {
        return this.snapshot.jobs.find((job) => job.id === id);
    }

    private receive(job: Job): void {
        const others = this.snapshot.jobs;
        const jobs = this.find(job.id) ? others.map((other) => (other.id === job.id ? job : other)) : [job, ...others];
        this.set({ jobs });
        if (job.status === "needs-room") void this.sendRoom(job);
    }

    private async sendRoom(job: Job): Promise<void> {
        const origin = this.origins.get(job.id);
        const room = origin && (await readRoom(origin));
        await host.call("jobs.provideRoom", { id: job.id, room: room ?? { roomName: "", messages: [] } });
    }

    private set(change: Partial<AgentsSnapshot>): void {
        this.snapshot = { ...this.snapshot, ...change };
        if (this.snapshot.jobs.length > 0) sessionStorage.setItem("construct_agents_open", "1");
        else sessionStorage.removeItem("construct_agents_open");
        this.listeners.forEach((listener) => listener());
    }
}

const isReadable = (event: MatrixEvent): boolean =>
    event.getType() === EventType.RoomMessage && !event.isRedacted() && typeof event.getContent().body === "string";

/** Collects the last messages of a room or thread, as this device shows them. */
export async function readRoom({ roomId, threadId }: Origin): Promise<RoomContext | null> {
    const client = MatrixClientPeg.get();
    const room = client?.getRoom(roomId);
    if (!client || !room) return null;
    const loaded = (): MatrixEvent[] => room.getLiveTimeline().getEvents();
    // Only the last few messages are loaded until someone scrolls up.
    const missing = CONTEXT_MESSAGES - loaded().length;
    if (!threadId && missing > 0) {
        await client.scrollback(room, missing).catch((error) => logger.warn("Could not load older messages", error));
    }
    const events = threadId ? (room.getThread(threadId)?.events ?? []) : loaded();
    await Promise.all(events.map((event) => client.decryptEventIfNeeded(event)));
    return {
        roomName: room.name,
        messages: events
            .filter(isReadable)
            .slice(-CONTEXT_MESSAGES)
            .map((event) => ({
                sender: event.sender?.name ?? event.getSender() ?? "Unknown",
                time: event.getDate()?.toISOString() ?? "",
                body: event.getContent().body.slice(0, CONTEXT_MESSAGE_CHARS),
            })),
    };
}

export const agents = new Agents();
