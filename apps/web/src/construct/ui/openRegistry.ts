/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import Modal from "../../Modal";
import { RegistryDialog } from "./RegistryDialog";

/** Opens the list of everything changed over base Element. */
export function openRegistry(entryId?: string): void {
    Modal.createDialog(RegistryDialog, { entryId }, "mx_ConstructRegistry_wrapper");
}
