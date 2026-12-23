/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { type JSX, useEffect, useState } from "react";
import { Button } from "@vector-im/compound-web";

import { agents } from "../agents";
import { host, WorkshopMissingError } from "../host";
import { type ModelChoice, type ModelSettings, type Role } from "../protocol";

const ROLES: Record<Role, { title: string; note: string }> = {
    chat: { title: "Answering", note: "Questions about a room, writing recipes and checking other people's" },
    build: { title: "Building", note: "Changing the client. Works best with the strongest model you have" },
};
const EFFORTS: Record<string, string> = { low: "Quick", medium: "Balanced", high: "Thorough" };
/** The others decide this themselves. */
const HAS_EFFORT = ["anthropic", "openai"];
/** Ollama lists these with the rest, but passes everything on to its own servers. */
const RUNS_ELSEWHERE = /[:-]cloud$/;

interface ChooserProps {
    role: Role;
    settings: ModelSettings;
    onChange: (settings: ModelSettings) => void;
}

function Chooser({ role, settings, onChange }: ChooserProps): JSX.Element {
    const saved = settings.roles[role];
    const [provider, setProvider] = useState(saved.provider);
    const [models, setModels] = useState<string[]>();
    const [error, setError] = useState<string>();
    const [typed, setTyped] = useState("");
    const chosen = settings.providers.find(({ id }) => id === provider)!;
    const model = provider === saved.provider ? saved.model : "";

    useEffect(() => {
        let current = true;
        setModels(undefined);
        setError(undefined);
        if (chosen.ready) {
            host.call("models.list", { provider }).then(
                (list) => current && setModels(list),
                (e: Error) => current && setError(e.message),
            );
        }
        return () => {
            current = false;
        };
    }, [provider, chosen.ready, chosen.url]);

    const choose = async (change: Partial<ModelChoice>): Promise<void> => {
        setError(undefined);
        const effort = HAS_EFFORT.includes(provider) ? (saved.effort ?? "medium") : undefined;
        try {
            onChange(await host.call("models.choose", { role, choice: { provider, model, effort, ...change } }));
            agents.retry();
        } catch (e) {
            setError((e as Error).message);
        }
    };

    const { title, note } = ROLES[role];
    // One that was chosen stays visible, also if the provider no longer lists it.
    const options = models && (model && !models.includes(model) ? [model, ...models] : models);
    return (
        <fieldset className="mx_ConstructModels_role">
            <legend>{title}</legend>
            <p className="mx_ConstructRegistry_meta">{note}</p>
            <div>
                <label>
                    Provider
                    <select value={provider} onChange={(event) => setProvider(event.target.value)}>
                        {settings.providers.map(({ id, name, ready }) => (
                            <option key={id} value={id}>
                                {ready ? name : `${name}, not set up`}
                            </option>
                        ))}
                    </select>
                </label>
                {options && options.length > 0 && (
                    <label>
                        Model
                        <select value={model} onChange={(event) => void choose({ model: event.target.value })}>
                            {!model && <option value="">Choose one</option>}
                            {options.map((id) => (
                                <option key={id} value={id}>
                                    {provider === "ollama" && RUNS_ELSEWHERE.test(id) ? `${id} (not on this PC)` : id}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {model && HAS_EFFORT.includes(provider) && (
                    <label>
                        Effort
                        <select
                            value={saved.effort ?? "medium"}
                            onChange={(event) => void choose({ effort: event.target.value })}
                        >
                            {Object.entries(EFFORTS).map(([id, name]) => (
                                <option key={id} value={id}>
                                    {name}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {!chosen.ready && (
                    <Button size="md" onClick={() => host.changeKey("askForKey", provider)}>
                        Set up {chosen.name}
                    </Button>
                )}
            </div>
            {chosen.ready && !models && !error && <p role="status">Asking {chosen.name} what it has…</p>}
            {error && <p role="alert">{error}</p>}
            {chosen.ready && (error || options?.length === 0) && (
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        void choose({ model: typed.trim() });
                    }}
                >
                    <label>
                        Name of the model
                        <input value={typed} onChange={(event) => setTyped(event.target.value)} />
                    </label>
                    <Button size="md" kind="secondary" type="submit" disabled={!typed.trim()}>
                        Use it
                    </Button>
                </form>
            )}
            {model && chosen.ready && !options?.length && (
                <p className="mx_ConstructRegistry_meta">
                    In use: {model} from {chosen.name}
                </p>
            )}
            {!model && models && (
                <p className="mx_ConstructRegistry_meta">Choose a model to switch to {chosen.name}.</p>
            )}
        </fieldset>
    );
}

/** Which models do the work, and the keys for the services they come from. */
export function ModelsPanel(): JSX.Element {
    const [settings, setSettings] = useState<ModelSettings | Error>();
    useEffect(() => {
        const load = (): void => void host.call("models.read").then(setSettings, setSettings);
        load();
        return host.on("key-saved", load);
    }, []);

    if (settings instanceof WorkshopMissingError) {
        return (
            <div className="mx_ConstructRegistry_details">
                <p>{settings.message} It downloads about 4 GB.</p>
                <Button size="md" onClick={() => host.tellShell("setup")}>
                    Set up
                </Button>
            </div>
        );
    }
    if (settings instanceof Error) return <p role="alert">{settings.message}</p>;
    if (!settings) return <p role="status">Reading your settings…</p>;
    return (
        <div className="mx_ConstructRegistry_details mx_ConstructModels">
            {(Object.keys(ROLES) as Role[]).map((role) => (
                <Chooser key={role} role={role} settings={settings} onChange={setSettings} />
            ))}
            <h3>Providers</h3>
            <p className="mx_ConstructRegistry_meta">
                Keys are stored encrypted on this PC. What you ask an agent goes to the provider you chose for it,
                including messages from encrypted rooms when you ask about those.
            </p>
            <ul className="mx_ConstructModels_providers">
                {settings.providers.map(({ id, name, ready, needsKey, url }) => (
                    <li key={id}>
                        <span>
                            {name}
                            <small>{!needsKey ? "Needs no key" : ready ? (url ?? "Ready") : "Not set up"}</small>
                        </span>
                        {needsKey && (
                            <Button size="md" kind="secondary" onClick={() => host.changeKey("askForKey", id)}>
                                {ready ? "Change" : "Set up"}
                            </Button>
                        )}
                        {needsKey && ready && (
                            <Button size="md" kind="tertiary" onClick={() => host.changeKey("forgetKey", id)}>
                                Forget
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}
