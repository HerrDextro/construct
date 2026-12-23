/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** The one message currently selected in the timeline, if any. */
class MessageSelection {
    private readonly listeners = new Set<() => void>();
    private selected: string | null = null;

    public get eventId(): string | null {
        return this.selected;
    }

    public isSelected(eventId: string | undefined): boolean {
        return eventId !== undefined && eventId === this.selected;
    }

    public select(eventId: string | null): void {
        if (eventId === this.selected) return;
        this.selected = eventId;
        this.listeners.forEach((listener) => listener());
    }

    public subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
}

export const selection = new MessageSelection();
