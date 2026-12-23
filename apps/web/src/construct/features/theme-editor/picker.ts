/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { AREA_SELECTORS } from "../../themes/areas";
import { type Area, OLDER_COLOURS } from "../../themes/theme";

export interface Pick {
    /** What was pointed at, in words. */
    label: string;
    area?: Area;
    /** The named colours that make it look the way it does, with what each is used for. */
    colours: { name: string; use: string }[];
}

const USES: [RegExp, string][] = [
    [/^background/, "Background"],
    [/^(border|outline|box-shadow)/, "Border"],
    [/^(fill|stroke)/, "Icon"],
    [/^(color|caret-color|text-decoration)/, "Text and icons"],
];

const useOf = (property: string): string | undefined => USES.find(([pattern]) => pattern.test(property))?.[1];
const isKnown = (name: string): boolean => name.startsWith("--cpd-color-") || name in OLDER_COLOURS;

/** Goes through every style rule that applies to one of the elements. */
function visitRules(elements: Element[], visit: (rule: CSSStyleRule, index: number) => void): void {
    const walk = (rules: CSSRuleList): void => {
        for (const rule of rules) {
            if (rule instanceof CSSStyleRule) {
                elements.forEach((element, index) => {
                    let applies = false;
                    try {
                        applies = element.matches(rule.selectorText);
                    } catch {
                        // a selector only other browsers understand
                    }
                    if (applies) visit(rule, index);
                });
            }
            if (rule instanceof CSSMediaRule && !window.matchMedia(rule.conditionText).matches) continue;
            if ("cssRules" in rule) walk(rule.cssRules as CSSRuleList);
        }
    };
    for (const sheet of document.styleSheets) {
        if (sheet.disabled) continue;
        try {
            walk(sheet.cssRules);
        } catch {
            // styles of another site
        }
    }
}

const isClear = (colour: string): boolean => colour === "transparent" || /^rgba\(.*, 0\)$/.test(colour);
const variablesIn = (value: string): string[] => [...value.matchAll(/--[\w-]+/g)].map(([name]) => name);

/**
 * Of the colours that rules name for one use, keeps those that really decide what is on screen: rules that lose to
 * another one name colours too, and changing those would do nothing. Finds out by trying each of them for a moment.
 */
function deciding(chain: Element[], element: Element, property: string, names: string[]): string[] {
    const styled = chain.filter((each) => each instanceof HTMLElement || each instanceof SVGElement);
    const before = styled.map((each) => each.getAttribute("style"));
    const shown = (): string => getComputedStyle(element).getPropertyValue(property);
    styled.forEach((each) => each.style.setProperty("transition", "none", "important"));
    const original = shown();
    const matching = names.filter((name) => {
        const values = styled.map((each) => each.style.getPropertyValue(name));
        styled.forEach((each) => each.style.setProperty(name, "rgb(1, 2, 3)"));
        const changed = shown() !== original;
        styled.forEach((each, i) => each.style.setProperty(name, values[i]));
        return changed;
    });
    styled.forEach((each, i) => {
        if (before[i] === null) each.removeAttribute("style");
        else each.setAttribute("style", before[i]);
    });
    return matching.length > 0 ? matching : names;
}

/** Works out which named colours an element is drawn with. */
export function inspect(target: Element): Pick {
    // What is behind it and the colour of its text usually come from something around it.
    const chain: Element[] = [];
    for (let element: Element | null = target; element; element = element.parentElement) chain.push(element);

    const uses: { index: number; use: string; names: string[] }[] = [];
    const definitions = new Map<string, Set<string>>();
    visitRules(chain, (rule, index) => {
        for (const [, property, value] of rule.style.cssText.matchAll(/([\w-]+):\s*([^;]*)/g)) {
            const names = variablesIn(value);
            if (names.length === 0) continue;
            const use = useOf(property);
            if (use) uses.push({ index, use, names });
            else if (property.startsWith("--") && !isKnown(property)) {
                const known = definitions.get(property) ?? new Set();
                names.forEach((name) => known.add(name));
                definitions.set(property, known);
            }
        }
    });

    const behind = chain.findIndex((element) => !isClear(getComputedStyle(element).backgroundColor));
    const written = Math.min(...uses.filter(({ use }) => use === "Text and icons").map(({ index }) => index));
    const found = new Map<string, Set<string>>();
    // Parts of Element often go through a name of their own, which stands for one of the general ones.
    const resolve = (name: string, use: string, seen: string[]): void => {
        if (isKnown(name)) found.set(name, (found.get(name) ?? new Set()).add(use));
        else if (!seen.includes(name)) definitions.get(name)?.forEach((next) => resolve(next, use, [...seen, name]));
    };
    for (const { index, use, names } of uses) {
        const matters =
            index === 0 ||
            (use === "Background" && index === behind) ||
            (use === "Text and icons" && index === written);
        if (matters) names.forEach((name) => resolve(name, use, []));
    }

    const keepDeciding = (element: Element | undefined, use: string, property: string): void => {
        const names = [...found].filter(([, uses]) => uses.has(use)).map(([name]) => name);
        if (!element || names.length < 2) return;
        const kept = deciding(chain, element, property, names);
        for (const name of names) {
            if (kept.includes(name)) continue;
            found.get(name)!.delete(use);
            if (found.get(name)!.size === 0) found.delete(name);
        }
    };
    keepDeciding(target, "Text and icons", "color");
    keepDeciding(chain[behind], "Background", "background-color");

    const area = (Object.keys(AREA_SELECTORS) as Area[]).find((id) => target.closest(AREA_SELECTORS[id]));
    const text = target.getAttribute("aria-label") ?? target.textContent?.trim() ?? "";
    return {
        label: text ? `“${text.slice(0, 40)}${text.length > 40 ? "…" : ""}”` : "that part",
        area,
        colours: [...found].map(([name, uses]) => ({ name, use: [...uses].join(", ") })),
    };
}

/**
 * Lets the user point at anything in the window, outlining what is under the pointer. Resolves to null if they press
 * Escape. Nothing they click on while pointing does what it normally does.
 */
export function pointAtSomething(ignore: Element | null, signal: AbortSignal): Promise<Pick | null> {
    return new Promise((resolve) => {
        const outline = document.createElement("div");
        outline.className = "mx_ConstructThemes_outline";
        document.body.appendChild(outline);
        const ending = new AbortController();
        const options = { capture: true, signal: ending.signal };
        const finish = (pick: Pick | null): void => {
            ending.abort();
            outline.remove();
            resolve(pick);
        };
        const targetOf = (event: Event): Element | null => {
            const target = event.target;
            return target instanceof Element && !ignore?.contains(target) ? target : null;
        };
        const block = (event: Event): void => {
            if (!targetOf(event)) return;
            event.preventDefault();
            event.stopPropagation();
        };
        document.addEventListener(
            "pointermove",
            (event) => {
                const box = targetOf(event)?.getBoundingClientRect();
                outline.style.display = box ? "block" : "none";
                if (!box) return;
                outline.style.translate = `${box.left}px ${box.top}px`;
                outline.style.width = `${box.width}px`;
                outline.style.height = `${box.height}px`;
            },
            options,
        );
        for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
            document.addEventListener(type, block, options);
        }
        document.addEventListener(
            "click",
            (event) => {
                const target = targetOf(event);
                block(event);
                if (target) finish(inspect(target));
            },
            options,
        );
        document.addEventListener(
            "keydown",
            (event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                finish(null);
            },
            options,
        );
        signal.addEventListener("abort", () => finish(null), { once: true });
    });
}
