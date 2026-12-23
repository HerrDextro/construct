/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX } from "react";

import { areaColours, mix, type Theme } from "../../themes/theme";

/** A tiny drawing of the client in a theme's colours. */
export function Preview({ theme }: { theme: Theme }): JSX.Element {
    const [spaces, rooms, header, timeline, composer] = (
        ["spaces", "rooms", "header", "timeline", "composer"] as const
    ).map((area) => areaColours(theme, area));
    const avatar = (accent: string, i: number): string =>
        theme.mono ? mix(accent, theme.background, i * 0.2) : ["#8a63d2", "#d2638f", "#4aa3a0", "#c98a3d"][i % 4];
    const line = (x: number, y: number, width: number, fill: string, opacity = 1): JSX.Element => (
        <rect x={x} y={y} width={width} height={2.6} rx={1.3} fill={fill} opacity={opacity} />
    );
    return (
        <svg viewBox="0 0 120 70" className="mx_ConstructThemes_preview" aria-hidden="true">
            <rect width={120} height={70} fill={timeline.background} />
            <rect width={12} height={70} fill={spaces.background} />
            <rect x={12} width={32} height={70} fill={rooms.background} />
            <rect x={44} width={76} height={11} fill={header.background} />
            <rect x={44} y={58} width={76} height={12} fill={composer.background} />
            {[0, 1, 2].map((i) => (
                <React.Fragment key={i}>
                    <rect
                        x={3}
                        y={5 + i * 10}
                        width={6}
                        height={6}
                        rx={2}
                        fill={i ? spaces.text : spaces.accent}
                        opacity={i ? 0.35 : 1}
                    />
                    <circle cx={19} cy={16 + i * 11} r={3} fill={avatar(rooms.accent, i)} />
                    {line(25, 14.7 + i * 11, i === 1 ? 14 : 11, rooms.text, i === 0 ? 1 : 0.6)}
                    <circle cx={51} cy={21 + i * 13} r={3.2} fill={avatar(timeline.accent, i + 1)} />
                    {line(58, 18 + i * 13, 14, mix(avatar(timeline.accent, i + 1), timeline.text, 0.35))}
                    {line(58, 22.6 + i * 13, [44, 30, 38][i], timeline.text, 0.85)}
                </React.Fragment>
            ))}
            {line(48, 4.2, 22, header.text)}
            <rect x={48} y={61} width={58} height={6} rx={3} fill="none" stroke={composer.text} strokeOpacity={0.35} />
            <circle cx={113} cy={64} r={3} fill={composer.accent} />
        </svg>
    );
}
