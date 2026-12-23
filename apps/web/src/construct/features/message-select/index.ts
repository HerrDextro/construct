/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import dis from "../../../dispatcher/dispatcher";
import { Action } from "../../../dispatcher/actions";
import { type Feature } from "../../features";
import { selection } from "./selection";

/** Moving further than this between press and release is a drag, such as selecting text. */
const CLICK_SLOP_PX = 6;

/** Parts of a message that already do something when clicked. */
const INTERACTIVE = [
    "a, button, input, textarea, select, summary, video, audio, img, [role=button], [contenteditable=true]",
    ".mx_MessageActionBar, .mx_EventTile_avatar, .mx_DisambiguatedProfile, .mx_Pill, .mx_EditMessageComposer",
].join(", ");

const tileOf = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element && !target.closest(INTERACTIVE)
        ? target.closest<HTMLElement>(".mx_RoomView_MessageList [data-event-id]")
        : null;

/**
 * Click a message to select it. The selection belongs to the message rather than to a place on screen, so it stays put
 * while new messages push it up. See ScrollHold for how the timeline keeps the selected message within reach.
 */
export const feature: Feature = {
    id: "message-select",
    name: "Message select",
    description: "Click a message to keep it selected, with its buttons showing, while new ones pour in. Esc lets go.",
    start: () => {
        let press: { eventId: string; x: number; y: number } | null = null;

        // Remember the message at the press, not the release: in a busy room another one may be there by then.
        const onPointerDown = (event: PointerEvent): void => {
            const eventId = event.button === 0 && tileOf(event.target)?.dataset.eventId;
            press = eventId ? { eventId, x: event.clientX, y: event.clientY } : null;
        };
        const onPointerUp = (event: PointerEvent): void => {
            const pressed = press;
            press = null;
            if (!pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_SLOP_PX) return;
            if (!window.getSelection()?.isCollapsed) return; // selecting text
            selection.select(selection.isSelected(pressed.eventId) ? null : pressed.eventId);
        };
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.key !== "Escape" || !selection.eventId) return;
            // An open menu or dialog gets its Escape first.
            if (document.querySelector(".mx_ContextualMenu_wrapper, .mx_Dialog")) return;
            selection.select(null);
            event.stopPropagation();
        };
        const dispatcherRef = dis.register((payload) => {
            if (payload.action === Action.ActiveRoomChanged) selection.select(null);
        });

        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("pointerup", onPointerUp, true);
        document.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            document.removeEventListener("pointerup", onPointerUp, true);
            document.removeEventListener("keydown", onKeyDown, true);
            dis.unregister(dispatcherRef);
            selection.select(null);
        };
    },
};
