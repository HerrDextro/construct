/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type OAuthRegistrationRequest } from "matrix-js-sdk/src/matrix";
import WebPlatform from "../vector/platform/WebPlatform";

/** What differs from Element in a browser when the client runs inside the Construct app. */
export class ConstructPlatform extends WebPlatform {
    /** Homeservers only let desktop apps, not websites, send people back to an address on their own PC after signing in. */
    public async getOAuthClientMetadata(): Promise<OAuthRegistrationRequest> {
        return { ...(await super.getOAuthClientMetadata()), application_type: "native" };
    }

    /** The name of this session in the user's list of devices. */
    public getDefaultDeviceDisplayName(): string {
        return "Construct on Windows";
    }
}
