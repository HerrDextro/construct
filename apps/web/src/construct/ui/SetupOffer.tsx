/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";
import { Button } from "@vector-im/compound-web";

import { host, WorkshopMissingError } from "../host";

/** Shown in place of whatever needs the source and tools that agents work with, as long as there are none. */
export function SetupOffer(): JSX.Element {
    return (
        <div className="mx_ConstructRegistry_details">
            <p>{new WorkshopMissingError().message} It downloads about 4 GB. You can keep chatting meanwhile.</p>
            <Button size="md" onClick={() => host.tellShell("setup")}>
                Set up
            </Button>
        </div>
    );
}
