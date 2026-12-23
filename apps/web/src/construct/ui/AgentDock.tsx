/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, type SyntheticEvent, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@vector-im/compound-web";

import { agents, type Notice } from "../agents";
import { host } from "../host";
import { type Job } from "../protocol";
import { openConstruct, openRegistry } from "./openRegistry";
import { Prose } from "./Prose";

const STATUS: Record<Job["status"], string> = {
    "running": "Working",
    "needs-room": "Working",
    "waiting": "Needs you",
    "done": "Done",
    "failed": "Didn't work",
    "stopped": "Stopped",
};

const isBusy = (job: Job): boolean => job.status === "running" || job.status === "needs-room";

function useElapsed(since: number, active: boolean): string {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!active) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [active]);
    const seconds = Math.max(0, Math.round((now - since) / 1000));
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function Progress({ job }: { job: Job }): JSX.Element {
    const elapsed = useElapsed(job.startedAt, true);
    const step = job.step ?? (job.kind === "deciding" ? "Reading your request" : "Thinking");
    return (
        <div className="mx_ConstructAgent_progress" role="status">
            <span className="mx_ConstructAgent_step">{step}</span>
            <span aria-hidden="true">{elapsed}</span>
        </div>
    );
}

function ReplyForm({ job }: { job: Job }): JSX.Element {
    const [text, setText] = useState("");
    const submit = (event: SyntheticEvent): void => {
        event.preventDefault();
        if (!text.trim()) return;
        void agents.reply(job.id, text.trim());
        setText("");
    };
    return (
        <form className="mx_ConstructAgent_reply" onSubmit={submit}>
            <input
                value={text}
                onChange={(event) => setText(event.target.value)}
                aria-label={`Reply to ${job.title}`}
                placeholder={job.kind === "build" ? "Ask for a change" : "Reply"}
            />
        </form>
    );
}

function Actions({ job }: { job: Job }): JSX.Element | null {
    const [posted, setPosted] = useState(false);
    const answer = job.messages.at(-1)?.text ?? "";
    const room = agents.destination(job.id);

    if (isBusy(job)) {
        return (
            <Button size="md" kind="tertiary" onClick={() => void agents.stop(job.id)}>
                Stop
            </Button>
        );
    }
    if (job.needsKey) {
        return (
            <Button size="md" onClick={() => openConstruct("models")}>
                Set up a model
            </Button>
        );
    }
    if (job.concerns) {
        return (
            <>
                <Button size="md" onClick={() => void agents.settle(job.id, false)}>
                    Throw it away
                </Button>
                <Button size="md" kind="tertiary" onClick={() => void agents.settle(job.id, true)}>
                    Use it anyway
                </Button>
            </>
        );
    }
    if (job.kind === "build") {
        if (!job.needsReload) return null;
        return (
            <>
                <Button size="md" onClick={() => host.tellShell("reload")}>
                    Reload to use it
                </Button>
                <Button size="md" kind="tertiary" onClick={() => openRegistry(job.featureId)}>
                    See what changed
                </Button>
            </>
        );
    }
    if (job.status !== "done") return null;
    return (
        <>
            {room && (
                <Button
                    size="md"
                    kind="secondary"
                    disabled={posted}
                    onClick={() => {
                        setPosted(true);
                        agents.post(job.id, answer).catch(() => setPosted(false));
                    }}
                >
                    {posted ? "Posted" : `Post to ${room}`}
                </Button>
            )}
            <Button size="md" kind="tertiary" onClick={() => void navigator.clipboard.writeText(answer)}>
                Copy
            </Button>
        </>
    );
}

function AgentCard({ job }: { job: Job }): JSX.Element {
    return (
        <article className="mx_ConstructAgent" data-status={job.status} aria-label={job.title}>
            <header>
                <h3>{job.title}</h3>
                <span className="mx_ConstructAgent_status">{STATUS[job.status]}</span>
                <button
                    type="button"
                    className="mx_ConstructDock_icon"
                    aria-label={`Dismiss ${job.title}`}
                    onClick={() => agents.dismiss(job.id)}
                >
                    ×
                </button>
            </header>
            <div className="mx_ConstructAgent_messages">
                {job.messages.map((message, i) =>
                    message.from === "you" ? (
                        // oxlint-disable-next-line react/no-array-index-key -- messages are only ever added at the end
                        <p key={i} className="mx_ConstructAgent_you">
                            {message.text}
                        </p>
                    ) : (
                        // oxlint-disable-next-line react/no-array-index-key -- messages are only ever added at the end
                        <Prose key={i} text={message.text} />
                    ),
                )}
            </div>
            {job.concerns && (
                <ul className="mx_ConstructAgent_concerns">
                    {job.concerns.map((concern) => (
                        <li key={concern}>{concern}</li>
                    ))}
                </ul>
            )}
            {isBusy(job) && <Progress job={job} />}
            <footer>
                <Actions job={job} />
            </footer>
            {!isBusy(job) && !job.needsKey && !job.concerns && <ReplyForm job={job} />}
        </article>
    );
}

function NoticeCard({ notice }: { notice: Notice }): JSX.Element {
    return (
        <article className="mx_ConstructAgent">
            <header>
                <h3>{notice.again ? "Your own features" : notice.setup ? "Set up agents" : "That didn't work"}</h3>
                <button
                    type="button"
                    className="mx_ConstructDock_icon"
                    aria-label="Dismiss"
                    onClick={() => agents.clearNotice()}
                >
                    ×
                </button>
            </header>
            <p>{notice.text}</p>
            {notice.setup && (
                <>
                    {!notice.again && (
                        <p>
                            This downloads Construct's source and the tools to build it, about 4 GB. You can keep
                            chatting meanwhile.
                        </p>
                    )}
                    <footer>
                        <Button size="md" onClick={() => host.tellShell("setup")}>
                            {notice.again ? "Bring them along" : "Set up"}
                        </Button>
                    </footer>
                </>
            )}
        </article>
    );
}

/** The panel in the corner where summoned agents report. Only the user sees it. Hidden while there are none. */
export function AgentDock(): JSX.Element | null {
    const { jobs, expanded, notice } = useSyncExternalStore(agents.subscribe, agents.getSnapshot);
    if (jobs.length === 0 && !notice) return null;

    const busy = jobs.filter(isBusy).length;
    const waiting = jobs.filter(({ status }) => status === "waiting").length;
    const finished = busy > 0 ? `${busy} working` : `${jobs.length} finished`;
    const summary = waiting > 0 ? `${waiting} waiting for you` : finished;
    return (
        <section className="mx_ConstructDock" aria-label="Agents">
            <button
                type="button"
                className="mx_ConstructDock_toggle"
                aria-expanded={expanded}
                data-busy={busy > 0}
                onClick={() => agents.setExpanded(!expanded)}
            >
                <img src="construct/logo.svg" alt="" width={20} height={20} />
                Agents
                {jobs.length > 0 && <span>{summary}</span>}
            </button>
            {expanded && (
                <div className="mx_ConstructDock_list">
                    {notice && <NoticeCard notice={notice} />}
                    {jobs.map((job) => (
                        <AgentCard key={job.id} job={job} />
                    ))}
                </div>
            )}
        </section>
    );
}
