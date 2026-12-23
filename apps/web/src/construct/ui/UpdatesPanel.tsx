/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useSyncExternalStore } from "react";
import { Button } from "@vector-im/compound-web";

import { type AppUpdate } from "../protocol";
import { updates } from "../updates";

function describe({ status, version, detail }: AppUpdate): string {
    switch (status) {
        case "unsupported":
            return "You built this copy from source, so it doesn't look for updates. Pull and build to get a newer one.";
        case "idle":
            return "Construct looks for a new version every hour.";
        case "checking":
            return "Looking for a new version…";
        case "none":
            return "You have the newest version.";
        case "downloading":
            return `Downloading version ${version}…`;
        case "ready":
            return `Version ${version} is ready to install.`;
        case "error":
            return `That didn't work. Construct will try again later. ${detail ?? ""}`;
    }
}

/** Which version of Construct this is, whether there is a newer one, and whether that may install itself. */
export function UpdatesPanel(): JSX.Element {
    const { update, automatic, installing } = useSyncExternalStore(updates.subscribe, updates.getSnapshot);
    if (!update) return <p role="status">Asking the app for its version…</p>;
    const { status, current, version, notes, needsPassword } = update;
    const busy = status === "checking" || status === "downloading";
    return (
        <div className="mx_ConstructRegistry_details">
            <h2>{status === "unsupported" ? "Construct from source" : `Construct ${current}`}</h2>
            <p role={status === "error" ? "alert" : "status"}>{describe(update)}</p>
            {status === "ready" && (
                <>
                    {notes?.trim() && (
                        <>
                            <h3>What's new in {version}</h3>
                            <p className="mx_ConstructRegistry_summary">{notes.trim()}</p>
                        </>
                    )}
                    <Button size="md" disabled={installing} onClick={() => void updates.install()}>
                        {installing ? "Getting ready…" : "Install and restart"}
                    </Button>
                </>
            )}
            {status !== "ready" && status !== "unsupported" && (
                <Button size="md" kind="secondary" disabled={busy} onClick={() => updates.check()}>
                    Check for updates
                </Button>
            )}
            {status !== "unsupported" && !needsPassword && (
                <label className="mx_ConstructSwitch">
                    {/* oxlint-disable-next-line jsx-a11y/role-has-required-aria-props -- a checkbox reports `checked` itself */}
                    <input
                        type="checkbox"
                        role="switch"
                        checked={automatic}
                        onChange={() => updates.setAutomatic(!automatic)}
                    />
                    <span>
                        Install updates by themselves
                        <small>
                            Construct restarts when you haven't touched it for ten minutes and aren't in a call. If you
                            built features of your own, they come along. That can take an agent, which uses your model.
                        </small>
                    </span>
                </label>
            )}
        </div>
    );
}
