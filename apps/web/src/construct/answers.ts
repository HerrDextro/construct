/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** What Element asks servers before it shows anything, and that has the same answer for months. None of it is secret. */
const LASTING = [
    /\/\.well-known\/matrix\/client$/,
    /\/_matrix\/client\/versions$/,
    /\/_matrix\/client\/v1\/auth_metadata$/,
    /\/_matrix\/identity\/v2$/,
];
const STORAGE_KEY = "construct_answers";
/** Only starting is worth a slightly old answer. Whoever asks later than this gets a new one. */
const STARTING_MS = 20_000;
/** When to ask again what was answered from memory: once starting no longer needs the connection. */
const ASK_AGAIN_MS = 10_000;
const LONGEST = 20_000;

type Answer = [status: number, body: string];

function read(): Record<string, Answer> {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY)!) ?? {};
    } catch {
        return {}; // damaged, so as good as none
    }
}

function write(url: string, answer: Answer | null): void {
    const { [url]: before, ...others } = read();
    if (before && answer && before[0] === answer[0] && before[1] === answer[1]) return;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(answer ? { ...others, [url]: answer } : others));
    } catch {
        // storage is full: it will have to be asked again
    }
}

/** Keeps an answer, or forgets it if the server now refuses to say. When a server has a problem, nothing changes. */
async function keep(url: string, response: Response): Promise<void> {
    if (response.status >= 500 || response.status === 429) return;
    const body = await response.text();
    // Many servers don't have all of these, and "not found" is an answer as well.
    const isAnswer = (response.ok || response.status === 404) && body.length < LONGEST;
    write(url, isAnswer ? [response.status, body] : null);
}

/**
 * Starting waits for up to six answers from servers, one after the other, although everything it then shows is on this
 * computer already. So for someone who is signed in, this gives the answers from last time at once, and asks the servers
 * again a little later, for next time. That also lets the app start without a connection.
 *
 * Returns a function that stops it.
 */
export function rememberAnswers(): () => void {
    const ask = window.fetch;
    const isSignedIn = !!localStorage.getItem("mx_user_id");
    const given = new Set<string>();

    const answer: typeof fetch = async (input, init) => {
        const url = input instanceof Request ? "" : String(input);
        const isLasting =
            (init?.method ?? "GET").toUpperCase() === "GET" && LASTING.some((lasting) => lasting.test(url));
        if (!isLasting) return ask.call(window, input, init);

        const known = isSignedIn && !given.has(url) && performance.now() < STARTING_MS ? read()[url] : undefined;
        if (known) {
            given.add(url);
            window.setTimeout(() => {
                ask.call(window, url, { ...init, signal: undefined })
                    .then((response) => keep(url, response))
                    .catch(() => {}); // no connection: the old answer has to do
            }, ASK_AGAIN_MS);
            return new Response(known[1], { status: known[0], headers: { "Content-Type": "application/json" } });
        }

        const response = await ask.call(window, input, init);
        void keep(url, response.clone()).catch(() => {});
        return response;
    };
    window.fetch = answer;
    return () => {
        if (window.fetch === answer) window.fetch = ask;
    };
}
