// @vitest-environment jsdom
/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { rememberAnswers } from "./answers";

const VERSIONS = "https://example.org/_matrix/client/versions";

describe("rememberAnswers", () => {
    const realFetch = window.fetch;
    const server = vi.fn<typeof fetch>();
    let stop: () => void;

    /** Starts the app anew, with whatever was stored before. */
    const start = (): void => {
        stop?.();
        window.fetch = server;
        stop = rememberAnswers();
    };
    const answers = (body: string, status = 200): void => {
        server.mockImplementation(async () => new Response(body, { status }));
    };
    const ask = async (url = VERSIONS): Promise<string> => (await window.fetch(url)).text();
    /** Lets what goes on in the background finish. */
    const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
        localStorage.clear();
        localStorage.setItem("mx_user_id", "@me:example.org");
        server.mockReset();
    });

    afterEach(() => {
        stop();
        window.fetch = realFetch;
        vi.useRealTimers();
    });

    it("gives last time's answer at once, and asks again for next time", async () => {
        answers("one");
        start();
        expect(await ask()).toBe("one");
        await settle();

        answers("two");
        start();
        server.mockClear();
        expect(await ask()).toBe("one");
        expect(server).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(server).toHaveBeenCalledTimes(1);

        start();
        expect(await ask()).toBe("two");
    });

    it("only answers from memory once, while starting", async () => {
        answers("one");
        start();
        await ask();
        await settle();

        start();
        answers("two");
        expect(await ask()).toBe("one");
        expect(await ask()).toBe("two");
    });

    it("asks the server when starting is over", async () => {
        answers("one");
        start();
        await ask();
        await settle();

        start();
        answers("two");
        vi.advanceTimersByTime(60_000);
        expect(await ask()).toBe("two");
    });

    it("asks the server when nobody is signed in", async () => {
        answers("one");
        start();
        await ask();
        await settle();

        localStorage.removeItem("mx_user_id");
        start();
        answers("two");
        expect(await ask()).toBe("two");
    });

    it("works without a connection", async () => {
        answers("one");
        start();
        await ask();
        await settle();

        server.mockRejectedValue(new TypeError("Failed to fetch"));
        start();
        expect(await ask()).toBe("one");
        await vi.advanceTimersByTimeAsync(10_000);
        start();
        expect(await ask()).toBe("one");
    });

    it("remembers that a server doesn't have something, but not that it has a problem", async () => {
        answers("{}", 404);
        start();
        await ask();
        await settle();
        start();
        answers("oh no", 502);
        expect((await window.fetch(VERSIONS)).status).toBe(404);
        await vi.advanceTimersByTimeAsync(10_000);
        start();
        expect((await window.fetch(VERSIONS)).status).toBe(404);
    });

    it("forgets an answer that the server now refuses to give", async () => {
        answers("one");
        start();
        await ask();
        await settle();
        start();
        answers("no", 403);
        await ask();
        await vi.advanceTimersByTimeAsync(10_000);
        start();
        expect((await window.fetch(VERSIONS)).status).toBe(403);
    });

    it("leaves everything else alone", async () => {
        const url = "https://example.org/_matrix/client/v3/sync";
        answers("one");
        start();
        await ask(url);
        await settle();
        answers("two");
        start();
        expect(await ask(url)).toBe("two");

        await window.fetch(VERSIONS, { method: "POST" });
        await settle();
        expect(localStorage.getItem("construct_answers")).toBeNull();
    });
});
