/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";

/** Something added to the client that can be switched on and off while it runs. */
export interface Feature {
    /** Same as its folder name and the `Construct-Feature` trailer of its commits. */
    id: string;
    name: string;
    /** One sentence for the person deciding whether to have it on. */
    description: string;
    /** Whether it is on until the user says otherwise. Defaults to true. */
    onByDefault?: boolean;
    /** Turns it on. Returns a function that turns it off again, leaving nothing behind. */
    start: () => () => void;
}

const STORAGE_KEY = "construct_features";

/** Runs features and remembers which ones the user switched off. The choice is kept per device. */
export class Features {
    private readonly running = new Map<string, () => void>();
    private readonly listeners = new Set<() => void>();
    private known: readonly Feature[] = [];
    private choices: Record<string, boolean> = {};

    /** Starts every feature that is switched on. One that fails is logged and skipped, so it cannot stop the client. */
    public start(features: readonly Feature[]): void {
        this.known = features;
        this.choices = this.load();
        for (const feature of features) if (this.wanted(feature)) this.turnOn(feature);
    }

    public list = (): readonly Feature[] => this.known;

    public get(id: string): Feature | undefined {
        return this.known.find((feature) => feature.id === id);
    }

    public isOn = (id: string): boolean => this.running.has(id);

    public setOn(id: string, on: boolean): void {
        const feature = this.get(id);
        if (!feature || this.isOn(id) === on) return;
        this.choices[id] = on;
        this.save();
        if (on) this.turnOn(feature);
        else this.turnOff(id);
        this.listeners.forEach((listener) => listener());
    }

    /** Writes the choices to storage. Needed after Element clears it, which it does on every login and logout. */
    public save(): void {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.choices));
    }

    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    private wanted(feature: Feature): boolean {
        return this.choices[feature.id] ?? feature.onByDefault ?? true;
    }

    private load(): Record<string, boolean> {
        try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
        } catch {
            return {};
        }
    }

    private turnOn(feature: Feature): void {
        try {
            this.running.set(feature.id, feature.start());
        } catch (error) {
            logger.error(`Construct feature ${feature.id} failed to start`, error);
        }
    }

    private turnOff(id: string): void {
        const stop = this.running.get(id);
        this.running.delete(id);
        try {
            stop?.();
        } catch (error) {
            logger.error(`Construct feature ${id} failed to stop cleanly`, error);
        }
    }
}

export const features = new Features();
