/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { selection } from "./selection";

/** Room to leave above a held message for its action bar and the floating date. */
const TOP_MARGIN = 56;

const SCROLL_KEYS = ["PageUp", "PageDown", "Home", "End"];

/**
 * Decides where a timeline that is following new messages should stop, so that the selected message stays reachable:
 *
 * - While the pointer is on the selected message, it does not move at all, so its buttons can be clicked.
 * - Otherwise it drifts up as messages arrive, like any other, until it gets to the top of the view and waits there.
 *
 * When the hold ends, the timeline catches up, unless the user has scrolled somewhere themselves in the meantime.
 */
export class ScrollHold {
    private held = false;
    /** Distance from the top of the view to the selected message, from when the pointer was last on it. */
    private pointerOffset: number | null = null;
    private stopListening?: () => void;
    private readonly getScroller: () => HTMLElement | null;
    private readonly resume: () => void;

    /**
     * @param getScroller - the scrolling element, or null if it is not there
     * @param resume - called when the timeline should go back to following new messages
     */
    public constructor(getScroller: () => HTMLElement | null, resume: () => void) {
        this.getScroller = getScroller;
        this.resume = resume;
    }

    public start(): void {
        const unsubscribe = selection.subscribe(this.onSelectionChange);
        const options = { capture: true, passive: true };
        document.addEventListener("pointermove", this.onPointerMove, options);
        document.addEventListener("wheel", this.onUserScroll, options);
        document.addEventListener("keydown", this.onKeyDown, options);
        this.stopListening = () => {
            unsubscribe();
            document.removeEventListener("pointermove", this.onPointerMove, options);
            document.removeEventListener("wheel", this.onUserScroll, options);
            document.removeEventListener("keydown", this.onKeyDown, options);
        };
    }

    public stop(): void {
        this.stopListening?.();
        this.stopListening = undefined;
        this.held = false;
    }

    /** The scroll position to use instead of the bottom, or null if nothing needs holding. */
    public position(): number | null {
        const scroller = this.getScroller();
        const tile = this.findTile();
        if (!scroller || !tile) return null;

        const offset = this.offsetOf(tile, scroller);
        const wanted = scroller.scrollTop + offset - (this.pointerOffset ?? TOP_MARGIN);
        const bottom = scroller.scrollHeight - scroller.clientHeight;
        // Rounding makes positions within a pixel of the bottom count as the bottom.
        if (wanted >= bottom - 1) return null;
        this.held = true;
        return Math.max(0, wanted);
    }

    private findTile(): HTMLElement | null {
        const { eventId } = selection;
        if (!eventId) return null;
        return this.getScroller()?.querySelector<HTMLElement>(`[data-event-id="${CSS.escape(eventId)}"]`) ?? null;
    }

    private offsetOf(tile: HTMLElement, scroller: HTMLElement): number {
        return tile.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    }

    private onSelectionChange = (): void => {
        this.pointerOffset = null;
        const tile = this.findTile();
        // It was selected by clicking on it, so that is where the pointer is.
        if (tile?.matches(":hover")) this.pointerOffset = this.offsetOf(tile, this.getScroller()!);
        this.release();
    };

    private onPointerMove = (event: PointerEvent): void => {
        if (!selection.eventId) return;
        const tile = this.findTile();
        if (tile && event.target instanceof Node && tile.contains(event.target)) {
            this.pointerOffset = this.offsetOf(tile, this.getScroller()!);
        } else if (this.pointerOffset !== null && !this.isInMenu(event.target)) {
            this.pointerOffset = null;
            this.release();
        }
    };

    /** The emoji picker and other menus of the message are drawn outside it, but using them is still using it. */
    private isInMenu(target: EventTarget | null): boolean {
        return target instanceof Element && target.closest(".mx_ContextualMenu_wrapper") !== null;
    }

    private onKeyDown = (event: KeyboardEvent): void => {
        if (SCROLL_KEYS.includes(event.key)) this.onUserScroll();
    };

    private onUserScroll = (): void => {
        this.held = false;
        const tile = this.findTile();
        if (tile && this.pointerOffset !== null) {
            // Measure again once the scroll has happened.
            requestAnimationFrame(() => {
                const scroller = this.getScroller();
                if (scroller && this.pointerOffset !== null) this.pointerOffset = this.offsetOf(tile, scroller);
            });
        }
    };

    private release(): void {
        if (!this.held) return;
        this.held = false;
        this.resume();
    }
}
