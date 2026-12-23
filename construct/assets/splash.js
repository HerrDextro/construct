/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * The first thing the page runs: covers it with one of the pictures until the app has something to show, then fades out.
 * It waits for nothing, so it is there for exactly as long as starting takes anyway. Part of the "scenery" feature, but
 * a plain script of its own, because the features are only loaded near the end of starting.
 */
(() => {
    const FADE_MS = 250;
    const GIVE_UP_MS = 20_000; // if starting fails, whatever Element says about it has to be visible
    const pictures = document.currentScript.dataset.pictures.split(" ").filter(Boolean);
    let choices = {};
    try {
        choices = JSON.parse(localStorage.getItem("construct_features")) ?? {};
    } catch {
        // damaged, so as good as none
    }
    if (choices.scenery === false || pictures.length === 0) return;

    const url = new URL(pictures[Math.floor(Math.random() * pictures.length)], document.baseURI).href;
    // Also used for the home screen, so that it shows the same one.
    document.documentElement.style.setProperty("--construct-scenery", `url("${url}")`);

    const cover = document.createElement("div");
    cover.id = "mx_ConstructSplash";
    cover.style.cssText =
        "position: fixed; inset: 0; z-index: 90; pointer-events: none; background: #0b0f0d var(--construct-scenery) center / cover";
    document.body.append(cover);

    const app = document.getElementById("matrixchat");
    const isReady = () => app.childElementCount > 0 && !app.querySelector(".mx_MatrixChat_splash");
    const observer = new MutationObserver(() => {
        if (isReady()) finish();
    });
    const finish = () => {
        observer.disconnect();
        clearTimeout(timer);
        cover.style.transition = `opacity ${FADE_MS}ms ease-in`;
        cover.style.opacity = "0";
        setTimeout(() => cover.remove(), FADE_MS);
    };
    const timer = setTimeout(finish, GIVE_UP_MS);
    observer.observe(app, { childList: true, subtree: true });
})();
