/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { SDKContextClass } from "../../../contexts/SDKContextClass";
import { type Feature } from "../../features";
import { heldNotifications } from "./HeldNotifications";

/** Delays popups and their sounds. Element's Notifier asks `heldNotifications` before showing each one. */
export const feature: Feature = {
    id: "delayed-notifications",
    name: "Delayed notifications",
    description: "Notifications arrive 15 to 75 minutes late, at random, so you seem less chronically online.",
    onByDefault: false, // others who install Construct did not ask for it
    start: () => {
        heldNotifications.start({
            // Looked up when needed, as nobody is logged in yet when features start.
            get client() {
                return SDKContextClass.instance.client;
            },
            notify: (event) => SDKContextClass.instance.notifier.evaluateEvent(event),
        });
        return () => void heldNotifications.stop();
    },
};
