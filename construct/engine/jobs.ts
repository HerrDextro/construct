/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { NeedsKeyError, runBuilder, runTalker, prompt } from "./agent.ts";
import { activate, buildPackages, buildWeb, StepError, test, typecheck } from "./build.ts";
import { dirtyFiles, git, requireClean, STATE_DIR } from "./git.ts";
import { readRegistry, type RegistryEntry } from "./registry.ts";
import { constructRelease, elementRelease, hasConstructRelease, type Incoming, mergeRelease } from "./update.ts";

export interface JobMessage {
    from: "you" | "agent";
    text: string;
}

/** One summoned agent, from the prompt that started it to its answer. Sent whole to the page on every change. */
export interface Job {
    id: string;
    kind: "deciding" | "chat" | "build";
    title: string;
    /** `needs-room`: waiting for the page to send the room's messages. `waiting`: the agent asked a question. */
    status: "running" | "needs-room" | "waiting" | "done" | "failed" | "stopped";
    /** What it is doing right now. */
    step?: string;
    messages: JobMessage[];
    /** Set when a new build is ready and the window has to reload to use it. */
    needsReload?: boolean;
    /** Set when it failed for lack of an API key. */
    needsKey?: boolean;
    featureId?: string;
    startedAt: number;
    /** Claude Code session to continue when the user replies to a build. */
    sessionId?: string;
}

export interface RoomContext {
    roomName: string;
    messages: { sender: string; time: string; body: string }[];
}

interface Route {
    kind: "chat" | "build";
    title: string;
    needsRoom: boolean;
    reply: string;
}

interface BuildReport {
    status: "done" | "question";
    message: string;
    featureId: string;
    name: string;
    summary: string;
}

const ROUTE_SCHEMA = {
    type: "object",
    properties: {
        kind: { type: "string", enum: ["chat", "build"] },
        title: { type: "string" },
        needsRoom: { type: "boolean" },
        reply: { type: "string" },
    },
    required: ["kind", "title", "needsRoom", "reply"],
};

const REPLY_SCHEMA = { type: "object", properties: { reply: { type: "string" } }, required: ["reply"] };

const BUILD_SCHEMA = {
    type: "object",
    properties: {
        status: { type: "string", enum: ["done", "question"] },
        message: { type: "string" },
        featureId: { type: "string", pattern: "^[a-z][a-z0-9-]{1,40}$" },
        name: { type: "string" },
        summary: { type: "string" },
    },
    required: ["status", "message", "featureId", "name", "summary"],
};

const MAX_FIX_ATTEMPTS = 2;
const JOBS_FILE = path.join(STATE_DIR, "jobs.json");
const LOCK_FILE = path.join(STATE_DIR, "build.lock");

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
/** Read through a function because TypeScript assumes a status cannot change while awaiting. */
const wasStopped = (job: Job): boolean => job.status === "stopped";
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Commits everything in the checkout, tagged so that the registry can attribute it. */
async function commit(subject: string, body: string, trailers: Record<string, string | undefined>): Promise<void> {
    const lines = Object.entries(trailers)
        .filter(([, value]) => value)
        .map(([key, value]) => `Construct-${key}: ${oneLine(value!)}`);
    await git(["add", "--all"]);
    await git(["commit", "--quiet", "--file=-"], `${oneLine(subject)}\n\n${body.trim()}\n\n${lines.join("\n")}\n`);
}

/** Runs every check and builds, returning the new build's name. Reports all failures at once, not just the first. */
async function verify(onStep: (step: string) => void): Promise<string> {
    if ((await dirtyFiles()).some((file) => file.startsWith("packages/"))) {
        onStep("Building the shared packages");
        await buildPackages();
    }
    onStep("Checking and building");
    const [build, ...checks] = await Promise.allSettled([buildWeb(), typecheck(), test()]);
    const failures = [build, ...checks].filter((result) => result.status === "rejected").map((result) => result.reason);
    if (failures.length > 0) {
        const output = failures.map((e) => (e instanceof StepError ? `## ${e.message}\n\n${e.output}` : messageOf(e)));
        throw new StepError(failures.map(messageOf).join(", "), output.join("\n\n"));
    }
    return (build as PromiseFulfilledResult<string>).value;
}

export class Jobs {
    private readonly jobs = new Map<string, Job>();
    private readonly stops = new Map<string, () => void>();
    private readonly emit: (job: Job) => void;

    public constructor(emit: (job: Job) => void) {
        this.emit = emit;
        this.load();
    }

    public get running(): boolean {
        return this.stops.size > 0 || fs.existsSync(LOCK_FILE);
    }

    public list(): Job[] {
        return [...this.jobs.values()];
    }

    /** Starts an agent on whatever was typed after /summon. */
    public summon(text: string): Job {
        const job: Job = {
            id: randomUUID(),
            kind: "deciding",
            title: oneLine(text).slice(0, 60),
            status: "running",
            messages: [{ from: "you", text }],
            startedAt: Date.now(),
        };
        this.jobs.set(job.id, job);
        this.start(job, () => this.decide(job));
        return job;
    }

    /** Continues a finished or waiting job with another message from the user. */
    public reply(id: string, text: string): void {
        const job = this.get(id);
        if (job.status === "running") throw new Error("Wait for the agent to finish first.");
        job.messages.push({ from: "you", text });
        this.start(job, () => (job.kind === "build" ? this.build(job, text) : this.decide(job)));
    }

    /** Answers a `needs-room` job. */
    public provideRoom(id: string, room: RoomContext): void {
        const job = this.get(id);
        if (job.status !== "needs-room") return;
        this.start(job, () => this.talk(job, room));
    }

    public stop(id: string): void {
        const job = this.get(id);
        job.status = "stopped";
        this.stops.get(id)?.();
        this.update(job, { step: undefined });
    }

    public dismiss(id: string): void {
        this.stops.get(id)?.();
        this.jobs.delete(id);
        this.save();
    }

    /** Takes a feature's code out, or puts it back, as a new commit. History is never rewritten. */
    public async setInstalled(entryId: string, installed: boolean): Promise<void> {
        await this.exclusive(async () => {
            await requireClean();
            const entry = (await readRegistry()).entries.find((e) => e.id === entryId);
            if (!entry || entry.kind === "core") throw new Error("That change can't be removed.");
            if ((entry.state === "active") === installed) return;

            try {
                await git(["revert", "--no-commit", ...(await commitsToRevert(entry))]);
            } catch {
                await git(["reset", "--hard", "--quiet", "HEAD"]);
                throw new Error(
                    `Later changes build on "${entry.name}", so it can't be undone automatically. ` +
                        `Try /summon ${installed ? "bring back" : "remove"} ${entry.name}.`,
                );
            }
            let build;
            try {
                build = await verify(() => {});
            } catch (error) {
                await git(["reset", "--hard", "--quiet", "HEAD"]);
                throw new Error(
                    `Construct doesn't build with that change, so nothing was touched. ${messageOf(error)}`,
                );
            }
            const verb = installed ? "Restore" : "Remove";
            await commit(`${verb} ${entry.name}`, "", { [`${verb}s`]: entry.id });
            await activate(build);
        });
    }

    private update(job: Job, change: Partial<Job>): void {
        Object.assign(job, change);
        if (!this.jobs.has(job.id)) return; // dismissed while running
        this.emit(job);
        this.save();
    }

    /** Merges a newer Element release, with an agent resolving any conflicts. */
    public upgrade(tag: string): Job {
        return this.merge(
            elementRelease(tag),
            { needsReload: true },
            `Construct is now on Element ${tag}. Reload to use it.`,
        );
    }

    /** Merges a release of Construct with the user's own features. Null if there is nothing in it they lack. */
    public async takeRelease(version: string): Promise<Job | null> {
        if (await hasConstructRelease(version)) return null;
        return this.merge(constructRelease(version), {}, `Your features now run on Construct ${version}.`);
    }

    private merge(incoming: Incoming, whenDone: Partial<Job>, message: string): Job {
        const title = `Update to ${incoming.name}`;
        const job: Job = {
            id: randomUUID(),
            kind: "build",
            title,
            status: "running",
            messages: [{ from: "you", text: title }],
            startedAt: Date.now(),
        };
        this.jobs.set(job.id, job);
        this.start(job, () =>
            this.exclusive(async () => {
                await requireClean();
                await mergeRelease(
                    incoming,
                    (step) => this.update(job, { step }),
                    async (conflicts) => {
                        const task = `${incoming.name} is being merged into this copy of Construct. Resolve the merge conflicts in these files, keeping both the release's changes and the features here working. Do not run git merge, add or commit.\n\n${conflicts.join("\n")}`;
                        await this.runBuilder(job, task);
                    },
                    async () => activate(await this.verifyWithFixes(job)),
                );
                this.finish(job, message, whenDone);
            }),
        );
        return job;
    }

    private get(id: string): Job {
        const job = this.jobs.get(id);
        if (!job) throw new Error("That agent is gone.");
        return job;
    }

    private start(job: Job, work: () => Promise<void>): void {
        this.stops.set(job.id, () => {});
        this.update(job, { status: "running", step: undefined, needsKey: false });
        work()
            .catch((error) => {
                if (!wasStopped(job)) {
                    this.finish(job, messageOf(error), { status: "failed", needsKey: error instanceof NeedsKeyError });
                }
            })
            .finally(() => this.stops.delete(job.id));
    }

    private finish(job: Job, text: string, change: Partial<Job> = {}): void {
        job.messages.push({ from: "agent", text });
        this.update(job, { status: "done", step: undefined, ...change });
    }

    /**
     * Works out what the user wants. Sees only what they typed: never room messages, nor replies based on them, so
     * nobody else in a room can word a message that gets code changed.
     */
    private async decide(job: Job): Promise<void> {
        const typed = job.messages.filter((m) => m.from === "you").map((m) => m.text);
        const run = runTalker<Route>(prompt("router"), typed.join("\n\n---\n\n"), ROUTE_SCHEMA);
        this.stops.set(job.id, run.stop);
        const { output: route } = await run.result;
        if (wasStopped(job)) return;

        if (route.kind === "build") {
            this.update(job, { kind: "build", title: route.title });
            return this.build(job, typed.at(-1)!);
        }
        this.update(job, { kind: "chat", title: route.title });
        if (route.needsRoom) this.update(job, { status: "needs-room", step: "Reading the room" });
        else if (typed.length > 1) await this.talk(job);
        else this.finish(job, route.reply);
    }

    private async talk(job: Job, room?: RoomContext): Promise<void> {
        const conversation = job.messages.map((m) => `${m.from === "you" ? "User" : "You"}: ${m.text}`).join("\n\n");
        const context = room ? `<room>\n${JSON.stringify(room)}\n</room>\n\n` : "";
        const run = runTalker<{ reply: string }>(prompt("chat"), `${context}${conversation}`, REPLY_SCHEMA);
        this.stops.set(job.id, run.stop);
        const { output } = await run.result;
        if (!wasStopped(job)) this.finish(job, output.reply);
    }

    private build(job: Job, request: string): Promise<void> {
        return this.exclusive(async () => {
            if (wasStopped(job)) return;
            await requireClean();
            try {
                const report = await this.runBuilder(job, request);
                if (report.status === "question" || (await dirtyFiles()).length === 0) {
                    return this.finish(job, report.message, {
                        status: report.status === "question" ? "waiting" : "done",
                    });
                }
                const build = await this.verifyWithFixes(job);
                const featureId = job.featureId ?? report.featureId;
                const isNew = !(await readRegistry()).entries.some((entry) => entry.id === featureId);
                await commit(isNew ? `Add ${report.name}` : `Change ${report.name}`, report.summary, {
                    Feature: featureId,
                    Name: report.name,
                    Prompt: request,
                });
                await activate(build);
                this.finish(job, report.message, { needsReload: true, featureId });
            } catch (error) {
                if (error instanceof NeedsKeyError) throw error;
                throw new Error(messageOf(error) + (await this.shelve(job)));
            } finally {
                if (wasStopped(job)) await this.shelve(job);
            }
        });
    }

    private async runBuilder(job: Job, input: string): Promise<BuildReport> {
        const run = runBuilder<BuildReport>(input, BUILD_SCHEMA, (step) => this.update(job, { step }), job.sessionId);
        this.stops.set(job.id, run.stop);
        const { output, sessionId } = await run.result;
        job.sessionId = sessionId;
        return output;
    }

    /** Verifies the checkout, handing failures back to the agent a couple of times before giving up. */
    private async verifyWithFixes(job: Job): Promise<string> {
        for (let attempt = 0; ; attempt++) {
            if (wasStopped(job)) throw new Error("Stopped.");
            try {
                return await verify((step) => this.update(job, { step }));
            } catch (error) {
                if (attempt >= MAX_FIX_ATTEMPTS || !(error instanceof StepError)) throw error;
                await this.runBuilder(job, `That does not pass yet. Fix it.\n\n${error.output}`);
            }
        }
    }

    /** Clears unfinished work out of the checkout without losing it. Returns a note saying where it went. */
    private async shelve(job: Job): Promise<string> {
        if ((await dirtyFiles()).length === 0) return "";
        await git(["stash", "push", "--include-untracked", "--quiet", "-m", `construct: ${job.title}`]);
        return " The unfinished work is kept in `git stash`, and your client is unchanged.";
    }

    /** Only one thing may change the checkout at a time, including from a second window or a terminal. */
    private async exclusive(work: () => Promise<void>): Promise<void> {
        fs.mkdirSync(STATE_DIR, { recursive: true });
        try {
            fs.writeFileSync(LOCK_FILE, String(process.pid), { flag: "wx" });
        } catch {
            const owner = Number(fs.readFileSync(LOCK_FILE, "utf8"));
            if (isAlive(owner)) throw new Error("Another change is being built. Try again when it's done.");
            fs.writeFileSync(LOCK_FILE, String(process.pid)); // left behind by a crash
        }
        try {
            await work();
        } finally {
            fs.rmSync(LOCK_FILE, { force: true });
        }
    }

    private load(): void {
        try {
            for (const job of JSON.parse(fs.readFileSync(JOBS_FILE, "utf8")) as Job[]) {
                if (job.status === "running") Object.assign(job, { status: "failed", step: undefined });
                this.jobs.set(job.id, job);
            }
        } catch {
            // no history yet
        }
    }

    /** Remembers builds across restarts. Chats are not written to disk: they can quote encrypted rooms. */
    private save(): void {
        fs.mkdirSync(STATE_DIR, { recursive: true });
        const builds = this.list().filter((job) => job.kind === "build");
        fs.writeFileSync(JOBS_FILE, JSON.stringify(builds.slice(-20)));
    }
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** What to revert, newest first, to flip an entry between installed and removed. */
async function commitsToRevert(entry: RegistryEntry): Promise<string[]> {
    const shas = entry.changes.map((change) => change.sha);
    if (entry.state === "removed") return [shas.at(-1)!]; // undo the removal
    // If it was brought back before, undoing that restoration already takes out everything older.
    const restored = await Promise.all(
        shas.map((sha) => git(["show", "-s", "--format=%(trailers:key=Construct-Restores,valueonly)", sha])),
    );
    return shas
        .slice(
            Math.max(
                0,
                restored.findLastIndex((value) => value.trim() !== ""),
            ),
        )
        .reverse();
}
