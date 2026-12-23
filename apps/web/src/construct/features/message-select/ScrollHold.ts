/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { selection } from "./selection";

/** Room to leave above a held message for its action bar and the floating date. */
const TOP_MARGIN = 56;

/**
 * Decides where a timeline that is following new messages should stop, so that the selected message stays reachable:
 *
 * - While the pointer is on the selected message, it does not move at all, so its buttons can be clicked.
 * - Otherwise it drifts up as messages arrive, like any other, until it gets to the top of the view and waits there.
 *
 * When the hold ends, the timeline catches up, unless the user has scrolled somewhere themselves in the meantime.
 *
 * It only ever decides about messages arriving. Once the user scrolls past the selected message they are done with it,
 * and it must not pull them back.
 */
export class ScrollHold {
    private held = false;
    /** Distance from the top of the view to the selected message, from when the pointer was last on it. */
    private pointerOffset: number | null = null;
    private pointerY = 0;
    /** The same distance for where it waits without the pointer. Less than the margin if it was that close already. */
    private restOffset = TOP_MARGIN;
    /** The user scrolled past it. */
    private passed = false;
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
        document.addEventListener("scroll", this.onScroll, options);
        this.stopListening = () => {
            unsubscribe();
            document.removeEventListener("pointermove", this.onPointerMove, options);
            document.removeEventListener("scroll", this.onScroll, options);
        };
    }

    public stop(): void {
        this.stopListening?.();
        this.stopListening = undefined;
        this.held = false;
    }

    /** Called when the user asks for the newest message. */
    public letGo(): void {
        this.held = false;
        this.pointerOffset = null;
        this.passed = true;
    }

    /** The scroll position to use instead of the bottom, or null if nothing needs holding. */
    public position(): number | null {
        const scroller = this.getScroller();
        const tile = this.findTile();
        if (!scroller || !tile || this.passed) return null;

        const offset = this.offsetOf(tile, scroller);
        const wanted = scroller.scrollTop + offset - (this.pointerOffset ?? this.restOffset);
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
        this.passed = false;
        const tile = this.findTile();
        const offset = tile ? this.offsetOf(tile, this.getScroller()!) : TOP_MARGIN;
        this.restOffset = Math.min(TOP_MARGIN, offset);
        // It was selected by clicking on it, so that is where the pointer is.
        if (tile?.matches(":hover")) this.pointerOffset = offset;
        this.release();
    };

    private onPointerMove = (event: PointerEvent): void => {
        this.pointerY = event.clientY;
        if (!selection.eventId) return;
        const tile = this.findTile();
        if (tile && event.target instanceof Node && tile.contains(event.target)) {
            this.pointerOffset = this.offsetOf(tile, this.getScroller()!);
        } else if (this.pointerOffset !== null && !this.isInMenu(event.target)) {
            this.restOffset = Math.min(TOP_MARGIN, this.pointerOffset);
            this.pointerOffset = null;
            this.release();
        }
    };

    /** The emoji picker and other menus of the message are drawn outside it, but using them is still using it. */
    private isInMenu(target: EventTarget | null): boolean {
        return target instanceof Element && target.closest(".mx_ContextualMenu_wrapper") !== null;
    }

    /** Follows where the user scrolls to, in whatever way. Holding moves the content, but not the message in view. */
    private onScroll = (event: Event): void => {
        const scroller = this.getScroller();
        const tile = event.target === scroller ? this.findTile() : null;
        if (!scroller || !tile) return;
        const offset = this.offsetOf(tile, scroller);
        if (Math.abs(offset - (this.pointerOffset ?? this.restOffset)) <= 1) return;

        this.held = false;
        if (this.pointerOffset !== null) {
            const { top, bottom } = tile.getBoundingClientRect();
            if (top <= this.pointerY && this.pointerY <= bottom) {
                this.pointerOffset = offset;
                return;
            }
            this.pointerOffset = null; // scrolled out from under the pointer, which gives no event of its own
        }
        this.restOffset = TOP_MARGIN;
        this.passed = offset < TOP_MARGIN - 1;
    };

    private release(): void {
        if (!this.held) return;
        this.held = false;
        this.resume();
    }
}
