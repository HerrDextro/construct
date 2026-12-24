/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/* The page works without any of this: the downloads are plain links, and everything about the warning is in the text. */

const byId = (id) => document.getElementById(id);

// Linux people get their own button first. Phones say Linux too, but can't run either.
if (/Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) {
    const [windows, linux] = byId("choices").children;
    linux.after(windows);
    linux.classList.add("button-main");
    windows.classList.remove("button-main");
}

// Themes
const shot = byId("theme-shot");
for (const button of document.querySelectorAll("[data-theme]")) {
    button.addEventListener("click", async () => {
        const next = new Image();
        next.src = `shots/${button.dataset.theme}.webp`;
        document.querySelector('[data-theme][aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        await next.decode().catch(() => {});
        if (button.getAttribute("aria-pressed") !== "true") return; // another one was clicked meanwhile
        shot.src = next.src;
        shot.alt = `Construct in the theme ${button.textContent.trim()}`;
    });
}

// What to do about the warning, at the moment that it is about to show
const guide = byId("after-download");
for (const link of document.querySelectorAll('[data-for="windows"]')) {
    link.addEventListener("click", () => guide.showModal());
}
guide.addEventListener("close", () => {
    if (guide.returnValue === "why") byId("windows-warning").scrollIntoView();
    guide.returnValue = "";
});

// Comparing a downloaded file with the published one
const RELEASE = "https://api.github.com/repos/HerrDextro/construct/releases/latest";
const release = fetch(RELEASE)
    .then((response) => (response.ok ? response.json() : undefined))
    .catch(() => undefined);

/** The fingerprint GitHub gives for one of the installers, in lowercase hexadecimal. */
const publishedFor = async (name) =>
    (await release)?.assets?.find((asset) => asset.name === name)?.digest?.replace(/^sha256:/, "");

const showRelease = async () => {
    const version = (await release)?.tag_name?.replace(/^v/, "");
    if (!version) return;
    byId("version").textContent = ` The newest version is ${version}.`;
    const fingerprint = await publishedFor("ConstructSetup.exe");
    if (!fingerprint) return;
    const code = document.createElement("span");
    code.className = "fingerprint";
    code.textContent = fingerprint;
    byId("published").replaceChildren(`SHA-256 of ConstructSetup.exe ${version}, according to GitHub: `, code);
};
void showRelease();

byId("file").addEventListener("change", async ({ target }) => {
    const [file] = target.files;
    if (!file) return;
    const verdict = byId("verdict");
    verdict.textContent = "Comparing…";
    const name = file.name.endsWith(".deb") ? "Construct.deb" : "ConstructSetup.exe";
    try {
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
        const actual = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        const expected = await publishedFor(name);
        if (!expected) verdict.textContent = `Couldn't ask GitHub. The fingerprint of your file is ${actual}`;
        else if (actual === expected) verdict.textContent = "This is exactly the file that GitHub made.";
        else {
            verdict.textContent =
                "This is not the newest installer. It may be an older version, or damaged. Download it again, and don't open this one.";
        }
    } catch {
        verdict.textContent = "Your browser couldn't read the file. Try choosing it again.";
    }
    target.value = ""; // so that choosing the same file again counts
});
