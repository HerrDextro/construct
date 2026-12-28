/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** Whether the user has Construct in front of them, so that a popup or a sound would tell them nothing new. */
export function isInFront(): boolean {
    return document.visibilityState === "visible" && document.hasFocus();
}
