/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Feature } from "../../features";
import { pictures } from "../../themes/areas";
import "./scenery.css";

const CLASS = "mx_ConstructScenery";
const PICTURE = "--construct-scenery";

export const feature: Feature = {
    id: "scenery",
    name: "Scenery",
    description:
        "Shows a picture of the Matrix while Construct starts and on the home screen, a different one each time.",
    start: () => {
        // On the page itself, because changing the theme clears everything set on its body.
        const { style, classList } = document.documentElement;
        // construct/assets/splash.js, which covers starting up, has picked one already unless this was off then.
        if (!style.getPropertyValue(PICTURE)) {
            const urls = [...pictures().values()];
            const url = urls[Math.floor(Math.random() * urls.length)];
            if (url) style.setProperty(PICTURE, `url("${new URL(url, document.baseURI).href}")`);
        }
        classList.add(CLASS);
        return () => {
            classList.remove(CLASS);
            style.removeProperty(PICTURE);
        };
    },
};
