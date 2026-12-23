/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

window.dialog.onData((/** @type {{ sources: { id: string, name: string, picture: string }[] }} */ { sources }) => {
    const buttons = sources.map(({ id, name, picture }) => {
        const button = document.createElement("button");
        const image = document.createElement("img");
        const label = document.createElement("span");
        image.src = picture;
        image.alt = "";
        label.textContent = name;
        button.append(image, label);
        button.addEventListener("click", () => window.dialog.answer(id));
        return button;
    });
    document.getElementById("sources")?.append(...buttons);
});
document.getElementById("cancel")?.addEventListener("click", () => window.close());
