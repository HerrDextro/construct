// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MatrixClient, MatrixError, MatrixEvent, SyncState } from "matrix-js-sdk/src/matrix";

import { CHECK_INTERVAL_MS, HeldNotifications, MAX_DELAY_MS, MIN_DELAY_MS, STORAGE_KEY } from "./HeldNotifications";

const ROOM = "!room:example.org";
const ME = "@me:example.org";

const message = (id: string | undefined, extra = {}): MatrixEvent =>
    new MatrixEvent({
        event_id: id,
        room_id: ROOM,
        sender: "@friend:example.org",
        type: "m.room.message",
        content: { msgtype: "m.text", body: "secret" },
        ...extra,
    });

describe("delayed notifications", () => {
    let held: HeldNotifications;
    let known: Map<string, MatrixEvent>;
    const read = new Set<string>();
    const shown: (string | undefined)[] = [];
    const invite = message(undefined, { type: "m.room.member", state_key: ME, content: { membership: "invite" } });
    const room = {
        roomId: ROOM,
        getMyMembership: vi.fn(),
        findEventById: (id: string) => known.get(id),
        hasUserReadEvent: (_user: string, id: string) => read.has(id),
        getUnreadNotificationCount: vi.fn(),
        getMember: () => null,
        currentState: { getStateEvents: () => invite },
    };
    const client = {
        getRoom: () => room,
        getUserId: () => ME,
        getSafeUserId: () => ME,
        getSyncState: vi.fn(),
        fetchRoomEvent: vi.fn(),
        getEventMapper: () => (raw: object) => new MatrixEvent(raw),
        decryptEventIfNeeded: async () => {},
    };

    const start = (): HeldNotifications => {
        const notifications = new HeldNotifications();
        notifications.start({
            client: client as unknown as MatrixClient,
            notify: (event) => {
                // As Element does: ask first, then show.
                if (!notifications.hold(event)) shown.push(event.getId());
            },
        });
        return notifications;
    };
    const receive = (event: MatrixEvent): boolean => {
        known.set(event.getId()!, event);
        return held.hold(event);
    };
    const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

    beforeEach(() => {
        vi.useFakeTimers();
        localStorage.clear();
        known = new Map();
        read.clear();
        shown.length = 0;
        room.getMyMembership.mockReturnValue("join");
        room.getUnreadNotificationCount.mockReturnValue(1);
        client.getSyncState.mockReturnValue(SyncState.Syncing);
        client.fetchRoomEvent.mockReset();
        held = start();
    });

    afterEach(async () => {
        await held.stop();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it.each([
        ["shortest", 0, MIN_DELAY_MS],
        ["longest", 1, MAX_DELAY_MS],
    ])("waits for the %s delay, then shows it once", async (_name, random, delay) => {
        vi.spyOn(Math, "random").mockReturnValue(random);
        expect(receive(message("$a"))).toBe(true);
        await wait(delay - CHECK_INTERVAL_MS);
        expect(shown).toEqual([]);
        await wait(2 * CHECK_INTERVAL_MS);
        expect(shown).toEqual(["$a"]);
        await wait(2 * MAX_DELAY_MS);
        expect(shown).toEqual(["$a"]);
    });

    it("keeps the messages of a room in order", async () => {
        vi.spyOn(Math, "random").mockReturnValueOnce(0.9).mockReturnValueOnce(0.1).mockReturnValueOnce(0.5);
        ["$a", "$b", "$c"].forEach((id) => receive(message(id)));
        await wait(MAX_DELAY_MS + CHECK_INTERVAL_MS);
        expect(shown).toEqual(["$a", "$b", "$c"]);
    });

    it("says nothing about messages that were read or removed meanwhile", async () => {
        const removed = message("$removed");
        receive(message("$read"));
        receive(removed);
        read.add("$read");
        vi.spyOn(removed, "isRedacted").mockReturnValue(true);
        await wait(MAX_DELAY_MS + CHECK_INTERVAL_MS);
        expect(shown).toEqual([]);
    });

    it("does not delay calls and verification requests", () => {
        expect(receive(message("$call", { type: "m.call.invite" }))).toBe(false);
        expect(receive(message("$rtc", { type: "org.matrix.msc4075.rtc.notification" }))).toBe(false);
        expect(receive(message("$verify", { content: { msgtype: "m.key.verification.request" } }))).toBe(false);
    });

    it("delays invites, and drops them once answered", async () => {
        room.getMyMembership.mockReturnValue("invite");
        expect(held.hold(invite)).toBe(true);
        await wait(MAX_DELAY_MS + CHECK_INTERVAL_MS);
        expect(shown).toHaveLength(1);

        held.hold(invite);
        room.getMyMembership.mockReturnValue("join");
        await wait(MAX_DELAY_MS + CHECK_INTERVAL_MS);
        expect(shown).toHaveLength(1);
    });

    describe("after a reload", () => {
        beforeEach(() => {
            receive(message("$a"));
            // The old page is gone without stopping anything, and the new one has not loaded the message.
            vi.clearAllTimers();
            known.clear();
            held = start();
        });

        it("fetches the message and still shows it, having stored nothing of its text", async () => {
            expect(localStorage.getItem(STORAGE_KEY)).not.toContain("secret");
            client.fetchRoomEvent.mockResolvedValue({ event_id: "$a", type: "m.room.message", content: {} });
            await wait(MAX_DELAY_MS + CHECK_INTERVAL_MS);
            expect(shown).toEqual(["$a"]);
        });

        it("skips it if nothing in the room is unread", async () => {
            room.getUnreadNotificationCount.mockReturnValue(0);
            await wait(MAX_DELAY_MS + CHECK_INTERVAL_MS);
            expect(client.fetchRoomEvent).not.toHaveBeenCalled();
            expect(localStorage.getItem(STORAGE_KEY)).toBe("[]");
        });

        it("waits until the client has caught up, and tries again if the connection fails", async () => {
            client.getSyncState.mockReturnValue(SyncState.Reconnecting);
            await wait(MAX_DELAY_MS + CHECK_INTERVAL_MS);
            expect(client.fetchRoomEvent).not.toHaveBeenCalled();

            client.getSyncState.mockReturnValue(SyncState.Syncing);
            client.fetchRoomEvent.mockRejectedValueOnce(new Error("offline"));
            client.fetchRoomEvent.mockResolvedValue({ event_id: "$a", type: "m.room.message", content: {} });
            await wait(CHECK_INTERVAL_MS);
            expect(shown).toEqual([]);
            await wait(CHECK_INTERVAL_MS);
            expect(shown).toEqual(["$a"]);
        });

        it("gives up on a message the server no longer has", async () => {
            client.fetchRoomEvent.mockRejectedValue(new MatrixError({ errcode: "M_NOT_FOUND" }, 404));
            await wait(MAX_DELAY_MS + 5 * CHECK_INTERVAL_MS);
            expect(client.fetchRoomEvent).toHaveBeenCalledOnce();
        });
    });

    it("shows what is waiting when switched off, and holds nothing from then on", async () => {
        receive(message("$a"));
        await held.stop();
        expect(shown).toEqual(["$a"]);
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
        expect(receive(message("$b"))).toBe(false);
    });
});
