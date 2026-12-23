// @vitest-environment jsdom

/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";

import SdkConfig from "../SdkConfig";
import { stopCollectingLogs } from "./logs";

describe("stopCollectingLogs", () => {
    const collect = (): { log: ReturnType<typeof vi.fn>; flush: ReturnType<typeof vi.fn> } => {
        const collector = { log: vi.fn(), flush: vi.fn() };
        window.mx_rage_logger = collector as unknown as typeof window.mx_rage_logger;
        return collector;
    };

    afterEach(() => {
        SdkConfig.reset();
        delete (window as { mx_rage_logger?: unknown }).mx_rage_logger;
    });

    it("lets go of the log when there is nowhere to send it", () => {
        const { log, flush } = collect();
        stopCollectingLogs();
        window.mx_rage_logger.log("info", "a line");
        expect(flush).toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
    });

    it("keeps it for bug reports", () => {
        SdkConfig.put({ bug_report_endpoint_url: "https://example.org" });
        const { log } = collect();
        stopCollectingLogs();
        window.mx_rage_logger.log("info", "a line");
        expect(log).toHaveBeenCalled();
    });
});
