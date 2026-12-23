/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";
import { createRoot } from "react-dom/client";

import dis from "../dispatcher/dispatcher";
import { Action } from "../dispatcher/actions";
import { waitForLogoutCleanup } from "../Lifecycle";
import { agents } from "./agents";
import { rememberAnswers } from "./answers";
import { features } from "./features";
import { allFeatures } from "./features/index";
import { host } from "./host";
import { stopCollectingLogs } from "./logs";
import { themes } from "./themes/store";
import { updates } from "./updates";
import { AgentDock } from "./ui/AgentDock";
import { noticeDialogs } from "./ui/dialogs";
import "./ui/construct.css";

/** Starts everything Construct adds to Element. Called once, just before the app loads. */
export function startConstruct(): void {
    rememberAnswers();
    stopCollectingLogs();
    noticeDialogs();
    features.start(allFeatures);
    dis.register(({ action }) => {
        if (action === Action.OnLoggedIn) saveChoices();
        // This is sent just before the cleanup starts, so look for it a moment later.
        if (action === Action.OnLoggedOut) void Promise.resolve().then(waitForLogoutCleanup).then(saveChoices);
    });
    if (!host.available) return;

    // The shell grants this without asking, as people expect of a desktop app. Element's settings can still turn it off.
    void window.Notification?.requestPermission();

    agents.start();
    const container = document.createElement("div");
    container.className = "mx_ConstructDock_root";
    document.body.appendChild(container);
    createRoot(container).render(React.createElement(AgentDock));
    reportWhenUp();
}

/** Puts back what Element clears from storage whenever someone signs in or out. */
function saveChoices(): void {
    features.save();
    themes.save();
    updates.save();
}

/** Tells the shell this build works, once the app has visibly rendered. Without it, the shell restores the last one. */
function reportWhenUp(): void {
    const timer = window.setInterval(() => {
        const app = document.getElementById("matrixchat");
        if (!app?.firstElementChild || app.querySelector(".mx_ErrorView")) return;
        window.clearInterval(timer);
        host.tellShell("ready");
    }, 500);
}
