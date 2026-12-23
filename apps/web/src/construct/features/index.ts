/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Feature } from "../features";

/** The part of webpack's `require.context` used here. */
interface FolderContext {
    keys(): string[];
    (path: string): { feature: Feature };
}
declare const require: { context(folder: string, recursive: boolean, pattern: RegExp): FolderContext };

// Found by folder rather than listed, so that adding or removing one feature never edits a line next to another's.
const folders = require.context("./", true, /^\.\/[^/]+\/index\.ts$/);

/** Every feature in this client: whatever each folder next to this file exports as `feature`. */
export const allFeatures: readonly Feature[] = folders.keys().map((path) => folders(path).feature);
