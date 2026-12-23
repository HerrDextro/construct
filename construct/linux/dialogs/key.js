/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** @type {(selector: string) => any} */
const find = (selector) => document.querySelector(selector);
const key = find("[name=key]");
const url = find("[name=url]");
let custom = false;

/** The app checks this again. Here it only says when Save makes sense. */
const isAddress = (/** @type {string} */ text) =>
    /^https:\/\/[^/]+/.test(text) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(text);
const validate = () => (find("#save").disabled = custom ? !isAddress(url.value.trim()) : key.value.trim().length < 8);
const save = () =>
    !find("#save").disabled && window.dialog.answer({ key: key.value, url: custom ? url.value : undefined });

window.dialog.onData((/** @type {any} */ data) => {
    custom = data.url !== undefined;
    const kept = data.keyring
        ? "It is stored encrypted in this desktop's keyring."
        : "This desktop has no keyring, so it is stored in a file that only your account can read.";
    find("#about").textContent = custom
        ? `Any service that speaks OpenAI's chat format works, such as LM Studio, Groq or Mistral. What you ask agents is sent there. If you add a key: ${kept.charAt(0).toLowerCase()}${kept.slice(1)}`
        : `Agents that use ${data.name} are billed to this key. ${kept}`;
    if (custom) find("#label").textContent = "Key, if it needs one";
    else find("#address").remove();
    if (data.keysPage) find("#get a").href = data.keysPage;
    else find("#get").remove();
    url.value = data.url ?? "";
    (custom ? url : key).focus();
    validate();
});
document.addEventListener("input", validate);
document.addEventListener("keydown", (event) => {
    if (event.key === "Enter") save();
    if (event.key === "Escape") window.close();
});
find("#save").addEventListener("click", save);
find("#cancel").addEventListener("click", () => window.close());
