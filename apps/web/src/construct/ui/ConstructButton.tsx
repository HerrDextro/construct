/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { _t } from "../../languageHandler";
import AccessibleButton from "../../components/views/elements/AccessibleButton";
import { host } from "../host";
import { openRegistry } from "./openRegistry";

/** Opens the change registry from the bottom of the space panel. */
export function ConstructButton({ isPanelCollapsed }: { isPanelCollapsed: boolean }): JSX.Element | null {
    if (!host.available) return null;
    return (
        <AccessibleButton
            className="mx_ConstructButton"
            title={_t("construct|changes")}
            disableTooltip={!isPanelCollapsed}
            placement="right"
            onClick={() => openRegistry()}
        >
            <img src="construct/logo.svg" alt="" width={24} height={24} />
            {isPanelCollapsed ? null : "Construct"}
        </AccessibleButton>
    );
}
