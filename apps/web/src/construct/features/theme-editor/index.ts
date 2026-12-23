/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React from "react";
import { createRoot } from "react-dom/client";

import { type Feature } from "../../features";
import { panel } from "./panel";
import { ThemePanel } from "./ThemePanel";
import "./theme-editor.css";

export const feature: Feature = {
    id: "theme-editor",
    name: "Theme editor",
    description:
        "Make your own themes, from one colour or down to the last button, and get other people's. In Settings → Appearance, or type /theme.",
    start: () => {
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root = createRoot(container);
        root.render(React.createElement(ThemePanel));
        panel.setEnabled(true);
        return () => {
            panel.setEnabled(false);
            root.unmount();
            container.remove();
        };
    },
};
