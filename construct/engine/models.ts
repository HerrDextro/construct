/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { ROOT, STATE_DIR } from "./git.ts";

/** `chat`: OpenAI's older format, which nearly every service speaks. `responses`: the one OpenAI's own models need. */
type Api = "anthropic" | "responses" | "chat";

/** Someone who runs models. Listed in construct/providers.json. */
export interface Provider {
    id: string;
    name: string;
    api: Api;
    /** Absent for `custom` until the user has filled it in. */
    url?: string;
    /** Absent if it needs no key. */
    keysPage?: string;
    env?: string;
}

/** `chat` answers questions and checks things. `build` changes the client. */
export type Role = "chat" | "build";

export interface ModelChoice {
    provider: string;
    model: string;
    effort?: string;
}

/** What the page gets to know. Never includes a key. */
export interface ModelSettings {
    providers: { id: string; name: string; ready: boolean; needsKey: boolean; url?: string }[];
    roles: Record<Role, ModelChoice>;
}

/** Thrown when there is no working account to run agents with, so that the page can offer to add one. */
export class NeedsKeyError extends Error {}

const DEFAULTS = path.join(ROOT, "construct/agents.json");
const CHOSEN = path.join(STATE_DIR, "agents.json");

/** For when there is no key to ask Anthropic itself with. */
const CLAUDE_MODELS = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2"];

const readJson = (file: string): any => JSON.parse(readFileSync(file, "utf8"));

const listed: Provider[] = readJson(path.join(ROOT, "construct/providers.json"));

/**
 * Keys come from the shell, which stores them encrypted, or from the environment in a terminal. They are taken out of
 * the environment at once, so that builds, tests and tools started from here do not inherit them.
 */
const keys = new Map<string, { key?: string; url?: string }>();
for (const { id, env } of listed) {
    if (env && process.env[env]) keys.set(id, { key: process.env[env] });
    if (env) delete process.env[env];
}
for (const [id, saved] of Object.entries(JSON.parse(process.env.CONSTRUCT_KEYS ?? "{}"))) keys.set(id, saved as object);
delete process.env.CONSTRUCT_KEYS;

function find(id: string): Provider {
    const provider = listed.find((each) => each.id === id);
    if (!provider) throw new Error(`There is no provider called "${id}".`);
    return { ...provider, url: provider.url ?? keys.get(id)?.url };
}

/**
 * Whether agents may use the Claude Code login of whoever works on Construct itself, through `.construct/local.json`
 * with `{"useClaudeCodeLogin": true}`. Anthropic does not allow products to run on their users' Claude subscriptions,
 * so the app never offers this, and the file is never committed or shipped.
 */
function usesLogin(): boolean {
    try {
        return readJson(path.join(STATE_DIR, "local.json")).useClaudeCodeLogin === true;
    } catch {
        return false; // no local settings
    }
}

function isReady({ id, url, keysPage }: Provider): boolean {
    if (id === "anthropic" && usesLogin()) return true;
    return url !== undefined && (!keysPage || keys.has(id));
}

function roles(): Record<Role, ModelChoice> {
    const defaults = readJson(DEFAULTS);
    try {
        return { ...defaults, ...readJson(CHOSEN) };
    } catch {
        return defaults; // nothing chosen yet
    }
}

/** Everything needed to run one kind of agent. */
export interface Account extends ModelChoice {
    api: Api;
    url: string;
    key?: string;
    /** What to call the provider in an error. */
    name: string;
}

export function accountFor(role: Role): Account {
    const choice = roles()[role];
    const provider = find(choice.provider);
    if (!isReady(provider)) {
        throw new NeedsKeyError(
            provider.id === "custom"
                ? "Agents are set to use another service, but it hasn't been set up yet."
                : `Agents need an API key from ${provider.name}. You can also choose another provider.`,
        );
    }
    return { ...choice, api: provider.api, url: provider.url!, key: keys.get(provider.id)?.key, name: provider.name };
}

export function readSettings(): ModelSettings {
    return {
        providers: listed.map(({ id, name, keysPage }) => {
            const provider = find(id);
            const needsKey = keysPage !== undefined || id === "custom";
            return { id, name, needsKey, ready: isReady(provider), url: id === "custom" ? provider.url : undefined };
        }),
        roles: roles(),
    };
}

/** Sets which model does one kind of work. Kept outside git, so that it never ends up in a feature. */
export function choose(role: Role, { provider, model, effort }: ModelChoice): ModelSettings {
    if (role !== "chat" && role !== "build") throw new Error(`There is no agent for "${role as string}".`);
    find(provider);
    // It ends up on a command line for Claude, so nothing that could be read as an option.
    if (!/^[\w@~][\w@~./:+-]{0,150}$/.test(model)) throw new Error(`"${model}" isn't the name of a model.`);
    if (effort !== undefined && !/^[a-z]{1,10}$/.test(effort)) throw new Error("That isn't a level of effort.");
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(CHOSEN, JSON.stringify({ ...roles(), [role]: { provider, model, effort } }, null, 4));
    return readSettings();
}

/** Headers that identify the user to a provider. */
export function authorization({ api, key }: Pick<Account, "api" | "key">): Record<string, string> {
    if (!key) return {};
    return api === "anthropic"
        ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
        : { Authorization: `Bearer ${key}` };
}

/** The models someone can choose from, as the provider lists them. */
export async function listModels(id: string): Promise<string[]> {
    const provider = find(id);
    if (!isReady(provider)) throw new NeedsKeyError(`${provider.name} hasn't been set up yet.`);
    const key = keys.get(id)?.key;
    if (provider.api === "anthropic" && !key) return CLAUDE_MODELS;

    let response;
    try {
        response = await fetch(`${provider.url}/models${provider.api === "anthropic" ? "?limit=1000" : ""}`, {
            headers: authorization({ api: provider.api, key }),
            signal: AbortSignal.timeout(15_000),
        });
    } catch {
        throw new Error(
            id === "ollama" ? "Ollama isn't running on this PC." : `${provider.name} can't be reached right now.`,
        );
    }
    if (response.status === 401 || response.status === 403) {
        throw new NeedsKeyError(`${provider.name} doesn't accept that key. Check it, or add another.`);
    }
    if (!response.ok) throw new Error(`${provider.name} didn't give a list of models (error ${response.status}).`);
    const { data } = (await response.json()) as { data?: { id: string }[] };
    // Google puts a folder in front of its models' names, which it accepts but does not need.
    const names = (data ?? []).map((model) => model.id.replace(/^models\//, ""));
    // Sold under the same roof, but not something to talk to.
    const other = /embed|whisper|tts|dall-e|image|audio|realtime|moderation|transcri|sora|veo|imagen/i;
    return names.filter((name) => !other.test(name));
}
