// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ScrollHold } from "./ScrollHold";
import { feature } from "./index";
import { selection } from "./selection";

const VIEW_HEIGHT = 500;

/** A timeline laid out by hand, since the test DOM does no layout. */
class FakeTimeline {
    public readonly scroller = document.createElement("div");
    public readonly tile = document.createElement("div");
    /** Distance from the top of the content to the message. */
    public tileTop = 900;
    public tileHeight = 60;
    public contentHeight = 1000;

    public constructor() {
        const list = document.createElement("ol");
        list.className = "mx_RoomView_MessageList";
        this.tile.dataset.eventId = "$one";
        this.tile.innerHTML = "<p>hello</p><a href='#'>link</a>";
        list.append(this.tile);
        this.scroller.append(list);
        document.body.append(this.scroller);
        Object.defineProperty(this.scroller, "scrollHeight", { get: () => this.contentHeight });
        Object.defineProperty(this.scroller, "clientHeight", { get: () => VIEW_HEIGHT });
        this.scroller.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
        this.tile.getBoundingClientRect = () => {
            const top = this.tileTop - this.scroller.scrollTop;
            return { top, bottom: top + this.tileHeight } as DOMRect;
        };
        this.scroller.scrollTop = 500;
    }

    public receiveMessages(height: number): void {
        this.contentHeight += height;
    }

    /** As the wheel, the scrollbar and the keyboard all do. */
    public scrollTo(position: number): void {
        this.scroller.scrollTop = position;
        this.scroller.dispatchEvent(new Event("scroll"));
    }

    public press(target: Element, x = 0): void {
        target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
        document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x, clientY: 0 }));
    }

    public movePointerTo(target: Element, y = 0): void {
        target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientY: y }));
    }
}

describe("message select", () => {
    let timeline: FakeTimeline;
    let hold: ScrollHold;
    let stopFeature: () => void;
    const resume = vi.fn();

    beforeEach(() => {
        resume.mockClear();
        timeline = new FakeTimeline();
        hold = new ScrollHold(() => timeline.scroller, resume);
        hold.start();
        stopFeature = feature.start();
    });

    afterEach(() => {
        stopFeature();
        hold.stop();
        document.body.replaceChildren();
    });

    const text = (): Element => timeline.tile.querySelector("p")!;

    it("selects the message that was pressed, even if another is under the pointer on release", () => {
        timeline.press(text());
        expect(selection.eventId).toBe("$one");
    });

    it("lets go on a second click and on Escape", () => {
        timeline.press(text());
        timeline.press(text());
        expect(selection.eventId).toBeNull();

        timeline.press(text());
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        expect(selection.eventId).toBeNull();
    });

    it("ignores links and drags", () => {
        timeline.press(timeline.tile.querySelector("a")!);
        expect(selection.eventId).toBeNull();
        timeline.press(text(), 40);
        expect(selection.eventId).toBeNull();
    });

    it("follows new messages normally when nothing is selected", () => {
        timeline.receiveMessages(300);
        expect(hold.position()).toBeNull();
    });

    it("keeps the message still while the pointer is on it", () => {
        selection.select("$one");
        timeline.movePointerTo(text());
        timeline.receiveMessages(300);
        expect(hold.position()).toBe(500);
    });

    it("keeps the message still when it moves within the content, as when the list grows upwards", () => {
        selection.select("$one");
        timeline.movePointerTo(text());
        timeline.receiveMessages(300);
        timeline.tileTop -= 80;
        expect(hold.position()).toBe(420);
    });

    it("lets the message drift up without the pointer, but not out of view", () => {
        selection.select("$one");
        timeline.receiveMessages(300);
        expect(hold.position()).toBeNull(); // still below the top
        timeline.receiveMessages(300);
        expect(hold.position()).toBe(900 - 56);
    });

    it("catches up when the pointer leaves", () => {
        selection.select("$one");
        timeline.movePointerTo(text());
        timeline.receiveMessages(300);
        hold.position();
        timeline.movePointerTo(document.body);
        expect(resume).toHaveBeenCalledOnce();
    });

    it("does not pull the timeline down if the user has scrolled away", () => {
        selection.select("$one");
        timeline.movePointerTo(text());
        timeline.receiveMessages(300);
        hold.position();
        timeline.scrollTo(300);
        timeline.movePointerTo(document.body);
        expect(resume).not.toHaveBeenCalled();
    });

    it("does not pull the user back up when they scroll past the message to the bottom", () => {
        selection.select("$one");
        timeline.receiveMessages(1000);
        timeline.scrollTo(1500);
        expect(hold.position()).toBeNull();
        timeline.receiveMessages(300);
        expect(hold.position()).toBeNull();
        // Back in view, it is held again.
        timeline.scrollTo(700);
        expect(hold.position()).toBe(900 - 56);
    });

    it("notices when the message is scrolled out from under a pointer that lies still", () => {
        selection.select("$one");
        timeline.movePointerTo(text(), 420);
        timeline.receiveMessages(1000);
        timeline.scrollTo(1500);
        timeline.receiveMessages(300);
        expect(hold.position()).toBeNull();
    });

    it("goes to the newest message when asked to", () => {
        selection.select("$one");
        timeline.movePointerTo(text());
        timeline.receiveMessages(1000);
        hold.letGo();
        expect(hold.position()).toBeNull();
    });

    it("never moves up for a message that was close to the top when it was clicked", () => {
        timeline.tileTop = 520;
        selection.select("$one");
        timeline.receiveMessages(300);
        expect(hold.position()).toBe(500);
    });
});
