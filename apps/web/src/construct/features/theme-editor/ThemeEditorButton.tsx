/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useSyncExternalStore } from "react";
import { Button } from "@vector-im/compound-web";

import Modal from "../../../Modal";
import { panel } from "./panel";

/** Opens the theme panel from Element's appearance settings. */
export function ThemeEditorButton(): JSX.Element | null {
    const { enabled } = useSyncExternalStore(panel.subscribe, panel.getSnapshot);
    if (!enabled) return null;
    return (
        <Button
            size="md"
            kind="secondary"
            onClick={() => {
                // The panel sits next to the app, which has to be visible to see what a colour does.
                Modal.forceCloseAllModals();
                panel.go({ name: "list" });
            }}
        >
            Make or get themes
        </Button>
    );
}
