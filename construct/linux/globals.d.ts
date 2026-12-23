/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** What dialogs/preload.cjs gives the pages in that folder. */
interface Window {
    dialog: { onData(callback: (data: any) => void): void; answer(answer: unknown): void };
}
