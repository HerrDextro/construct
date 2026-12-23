/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useEffect, useId, useState } from "react";

const HEX = /^#[0-9a-f]{6}$/i;

interface ColourFieldProps {
    label: string;
    note?: string;
    value: string;
    onChange: (colour: string) => void;
    /** Given when the colour is set on purpose rather than following from others. Lets it follow them again. */
    onReset?: () => void;
}

/** A colour with its name: a swatch that opens the system's picker, and its code to type or paste. */
export function ColourField({ label, note, value, onChange, onReset }: ColourFieldProps): JSX.Element {
    const id = useId();
    const [draft, setDraft] = useState(value);
    useEffect(() => setDraft(value), [value]);
    return (
        <div className="mx_ConstructThemes_colour" data-set={onReset !== undefined}>
            <input
                id={id}
                type="color"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                aria-describedby={note ? `${id}-note` : undefined}
            />
            <label htmlFor={id}>
                {label}
                {note && <small id={`${id}-note`}>{note}</small>}
            </label>
            {onReset && (
                <button type="button" className="mx_ConstructThemes_link" onClick={onReset}>
                    Reset
                </button>
            )}
            <input
                type="text"
                spellCheck={false}
                aria-label={`${label}, as a code`}
                aria-invalid={!HEX.test(draft)}
                value={draft}
                onChange={(event) => {
                    const text = event.target.value.trim();
                    setDraft(text);
                    const code = text.startsWith("#") ? text : `#${text}`;
                    if (HEX.test(code)) onChange(code.toLowerCase());
                }}
                onBlur={() => setDraft(value)}
            />
        </div>
    );
}
