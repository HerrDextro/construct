// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";

import { ConstructPlatform } from "./ConstructPlatform";

describe("ConstructPlatform", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("signs in as a desktop app, which may return to an address on this PC", async () => {
        const serviceWorker = { addEventListener: vi.fn(), register: async () => ({ update: async () => {} }) };
        vi.stubGlobal("navigator", { ...navigator, userAgent: "", serviceWorker });
        const metadata = await new ConstructPlatform().getOAuthClientMetadata();
        expect(metadata.application_type).toBe("native");
        expect(metadata.redirect_uris?.[0]).toMatch(/^http:\/\/localhost/);
    });
});
