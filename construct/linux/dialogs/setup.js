/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

const log = /** @type {HTMLElement} */ (document.getElementById("log"));
const close = /** @type {HTMLElement} */ (document.getElementById("close"));

window.dialog.onData((/** @type {{ line?: string, failed?: boolean }} */ { line, failed }) => {
    if (line) {
        const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
        log.append(`${line}\n`);
        if (atEnd) log.scrollTop = log.scrollHeight;
    }
    if (failed) {
        close.textContent = "Close";
        document.querySelector("progress")?.remove();
    }
});
close.addEventListener("click", () => window.close());
