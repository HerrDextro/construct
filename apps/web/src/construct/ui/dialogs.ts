/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import Modal, { ModalManagerEvent } from "../../Modal";

/**
 * Marks the page while a dialog is open, for what has to get out of its way. In CSS alone this would be
 * `body:has(.mx_Dialog_wrapper)`, but a :has() that high up makes the browser restyle much of the page whenever
 * anything in it changes: several milliseconds for each message the mouse passes.
 */
export function noticeDialogs(): void {
    const update = (): void => void document.body.classList.toggle("mx_ConstructDialogOpen", Modal.hasDialogs());
    // Closing all dialogs at once is announced just before it happens.
    const updateSoon = (): void => queueMicrotask(update);
    // For as long as the app is open.
    Modal.on(ModalManagerEvent.Opened, updateSoon);
    Modal.on(ModalManagerEvent.Closed, updateSoon);
}
