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
        this.tile.getBoundingClientRect = () => ({ top: this.tileTop - this.scroller.scrollTop }) as DOMRect;
        this.scroller.scrollTop = 500;
    }

    public receiveMessages(height: number): void {
        this.contentHeight += height;
    }

    public press(target: Element, x = 0): void {
        target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
        document.body.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x, clientY: 0 }));
    }

    public movePointerTo(target: Element): void {
        target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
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
        timeline.scroller.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
        timeline.movePointerTo(document.body);
        expect(resume).not.toHaveBeenCalled();
    });
});
