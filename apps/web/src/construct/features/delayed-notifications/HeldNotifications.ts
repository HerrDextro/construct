/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
    EventType,
    type MatrixClient,
    MatrixError,
    type MatrixEvent,
    MsgType,
    type Room,
    SyncState,
} from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import { KnownMembership } from "matrix-js-sdk/src/types";

const MINUTE_MS = 60 * 1000;
export const MIN_DELAY_MS = 15 * MINUTE_MS;
export const MAX_DELAY_MS = 75 * MINUTE_MS;

/** Due times are compared with the clock this often. Unlike one long timer, that stays right when the PC sleeps. */
export const CHECK_INTERVAL_MS = 10 * 1000;

export const STORAGE_KEY = "construct_delayed_notifications";

/** How long to hold back the next notification, from MIN_DELAY_MS to MAX_DELAY_MS. */
function pickDelay(): number {
    // TODO(human): every delay is equally likely now, which works but is not how people check their phone. Reshape it.
    return MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS);
}

/** A notification waiting to be shown. Only ids are stored, never what a message says. */
interface Held {
    roomId: string;
    /** Missing for an invite, which has no event id until it is accepted. */
    eventId?: string;
    due: number;
}

/** What is needed from the client: who is logged in, and Element's own way to notify about an event. */
export interface NotificationTarget {
    client: MatrixClient | undefined;
    notify: (event: MatrixEvent) => void;
}

/** Calls and verification requests, which have expired by the time a delay is over. */
function cannotWait(event: MatrixEvent): boolean {
    return (
        event.getType() === EventType.RTCNotification ||
        event.getType() === EventType.CallInvite ||
        event.getContent().msgtype === MsgType.KeyVerificationRequest
    );
}

function isInviteFor(userId: string | null | undefined, event: MatrixEvent): boolean {
    return (
        event.getType() === EventType.RoomMember &&
        event.getStateKey() === userId &&
        event.getContent().membership === KnownMembership.Invite
    );
}

const isSame = (a: Held, b: Held): boolean => a.roomId === b.roomId && a.eventId === b.eventId && a.due === b.due;

/**
 * Keeps notifications back for a random time, then hands them to Element again unless they were read meanwhile.
 * The waiting list lives in localStorage, so that it survives reloads and is wiped on logout.
 */
export class HeldNotifications {
    private target: NotificationTarget | null = null;
    private timer?: number;
    private checking = false;
    /** True while handing an event back to Element, so that it is not held a second time. */
    private releasing = false;

    public start(target: NotificationTarget): void {
        this.target = target;
        this.timer = window.setInterval(() => void this.releaseDue(), CHECK_INTERVAL_MS);
    }

    /** Stops holding notifications, and shows the ones still waiting. */
    public async stop(): Promise<void> {
        const target = this.target;
        window.clearInterval(this.timer);
        this.target = null;
        const waiting = this.load();
        localStorage.removeItem(STORAGE_KEY);
        if (!target) return;
        for (const held of waiting) await this.release(held, target);
    }

    /** Called by Element when it is about to notify. Returns true if the notification will come later instead. */
    public hold(event: MatrixEvent): boolean {
        if (!this.target || this.releasing || cannotWait(event)) return false;
        const roomId = event.getRoomId();
        if (!roomId) return false;
        const eventId = isInviteFor(this.target.client?.getUserId(), event) ? undefined : event.getId();

        const waiting = this.load();
        // Never before an earlier message of the same room, or a conversation would arrive in shuffled order. The
        // earlier one is due within the maximum delay of its own arrival, so this cannot exceed the maximum either.
        const due = Math.max(
            Date.now() + pickDelay(),
            ...waiting.filter((held) => held.roomId === roomId).map((held) => held.due),
        );
        try {
            this.save([...waiting, { roomId, eventId, due }]);
            return true;
        } catch (error) {
            logger.warn("Could not delay a notification, showing it now", error);
            return false;
        }
    }

    private async releaseDue(): Promise<void> {
        const target = this.target;
        // Until it has caught up with the server, the client does not know what was read elsewhere.
        if (!target || this.checking || target.client?.getSyncState() !== SyncState.Syncing) return;

        this.checking = true;
        try {
            const now = Date.now();
            const due = this.load()
                .filter((held) => held.due <= now)
                .sort((a, b) => a.due - b.due);
            for (const held of due) {
                if (this.target !== target) return; // stopped meanwhile, which released the rest
                this.save(this.load().filter((other) => !isSame(other, held)));
                const done = await this.release(held, target);
                if (!done && this.target === target) this.save([held, ...this.load()]);
            }
        } finally {
            this.checking = false;
        }
    }

    /** Shows a notification if it is still news. Returns false if that could not be found out and is worth a retry. */
    private async release(held: Held, target: NotificationTarget): Promise<boolean> {
        const room = target.client?.getRoom(held.roomId);
        if (!target.client || !room) return true;

        let event: MatrixEvent | null;
        try {
            event = await this.findUnread(held, room, target.client);
        } catch (error) {
            logger.warn("Could not look up a delayed notification", error);
            // The server answering that there is no such message for us is final. Being offline is not.
            return error instanceof MatrixError && (error.httpStatus === 403 || error.httpStatus === 404);
        }
        if (!event) return true;

        this.releasing = true;
        try {
            target.notify(event);
        } catch (error) {
            logger.warn("Could not show a delayed notification", error);
        } finally {
            this.releasing = false;
        }
        return true;
    }

    /** The event to notify about, or null if it was read, removed or answered in the meantime. */
    private async findUnread({ eventId }: Held, room: Room, client: MatrixClient): Promise<MatrixEvent | null> {
        const userId = client.getSafeUserId();
        if (!eventId) {
            if (room.getMyMembership() !== KnownMembership.Invite) return null;
            return room.currentState.getStateEvents(EventType.RoomMember, userId);
        }
        if (room.getMyMembership() !== KnownMembership.Join) return null;

        let event = room.findEventById(eventId);
        if (event) {
            if (room.hasUserReadEvent(userId, eventId)) return null;
        } else {
            // After a reload, only the latest messages are loaded. Older ones cannot be compared with the read
            // receipt, but a room without anything unread settles it.
            if (room.getUnreadNotificationCount() === 0) return null;
            const raw = await client.fetchRoomEvent(room.roomId, eventId);
            event = client.getEventMapper()({ ...raw, room_id: room.roomId });
            event.sender ??= room.getMember(event.getSender()!);
            await client.decryptEventIfNeeded(event);
        }
        return event.isRedacted() ? null : event;
    }

    private load(): Held[] {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
        } catch {
            return [];
        }
    }

    private save(waiting: Held[]): void {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(waiting));
    }
}

export const heldNotifications = new HeldNotifications();
