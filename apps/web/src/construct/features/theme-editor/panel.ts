/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Theme } from "../../themes/theme";

export type Page =
    | { name: "list" }
    | { name: "new" }
    | { name: "gallery" }
    | { name: "import" }
    | { name: "edit"; theme: string }
    | { name: "share"; theme: Theme };

interface PanelSnapshot {
    /** Whether the feature is on at all. */
    enabled: boolean;
    /** What the panel shows, or null while it is closed. */
    page: Page | null;
}

/** Which page of the theme panel is open. */
class Panel {
    private snapshot: PanelSnapshot = { enabled: false, page: null };
    private readonly listeners = new Set<() => void>();

    public getSnapshot = (): PanelSnapshot => this.snapshot;

    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    public setEnabled(enabled: boolean): void {
        this.set({ enabled, page: null });
    }

    public go(page: Page | null): void {
        this.set({ ...this.snapshot, page });
    }

    private set(snapshot: PanelSnapshot): void {
        this.snapshot = snapshot;
        this.listeners.forEach((listener) => listener());
    }
}

export const panel = new Panel();
