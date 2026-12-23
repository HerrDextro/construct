// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";

import Modal, { ModalManagerEvent } from "../../Modal";
import { noticeDialogs } from "./dialogs";

describe("noticeDialogs", () => {
    it("marks the page for as long as a dialog is open", async () => {
        const hasDialogs = vi.spyOn(Modal, "hasDialogs").mockReturnValue(false);
        const isMarked = (): boolean => document.body.classList.contains("mx_ConstructDialogOpen");
        noticeDialogs();

        hasDialogs.mockReturnValue(true);
        Modal.emit(ModalManagerEvent.Opened);
        await Promise.resolve();
        expect(isMarked()).toBe(true);

        // One of two was closed.
        Modal.emit(ModalManagerEvent.Closed);
        await Promise.resolve();
        expect(isMarked()).toBe(true);

        // Closing all of them is announced just before it happens.
        Modal.emit(ModalManagerEvent.Closed);
        hasDialogs.mockReturnValue(false);
        await Promise.resolve();
        expect(isMarked()).toBe(false);
    });
});
