/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useMemo } from "react";

import Markdown from "../../Markdown";
import { sanitizedHtmlNode } from "../../HtmlUtils";

/** An agent's Markdown, put through the same sanitiser as messages from other people. */
export function Prose({ text }: { text: string }): JSX.Element {
    const content = useMemo(
        () => sanitizedHtmlNode(new Markdown(text).toHTML({ externalLinks: true }), "mx_ConstructProse markdown-body"),
        [text],
    );
    return <>{content}</>;
}
