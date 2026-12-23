/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import SdkConfig from "../SdkConfig";

/**
 * Element keeps every line it logs in memory, to send along with bug reports. Without somewhere to send those to, that
 * would only grow for as long as the app is open.
 */
export function stopCollectingLogs(): void {
    const collector = window.mx_rage_logger;
    if (!collector || SdkConfig.get().bug_report_endpoint_url) return;
    collector.flush();
    collector.log = () => {};
}
