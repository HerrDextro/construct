/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { _td } from "../languageHandler";
import { Command } from "../slash-commands/command";
import { CommandCategories } from "../slash-commands/interface";
import { reject, success } from "../slash-commands/utils";
import { agents } from "./agents";
import { panel } from "./features/theme-editor/panel";
import { host } from "./host";
import { openConstruct, openRegistry } from "./ui/openRegistry";

/** The commands Construct adds to the message box. */
export const constructCommands = [
    new Command({
        command: "summon",
        args: "<anything>",
        description: _td("construct|summon"),
        category: CommandCategories.actions,
        isEnabled: () => host.available,
        runFn: function (_cli, roomId, threadId, args) {
            if (!args?.trim()) return reject(this.getUsage());
            void agents.summon(args.trim(), roomId, threadId);
            return success();
        },
    }),
    new Command({
        command: "recipes",
        description: _td("construct|browse_recipes"),
        category: CommandCategories.actions,
        isEnabled: () => host.available,
        hideCompletionAfterSpace: true,
        runFn: () => {
            openConstruct("recipes");
            return success();
        },
    }),
    new Command({
        command: "models",
        description: _td("construct|agent_models"),
        category: CommandCategories.actions,
        isEnabled: () => host.available,
        hideCompletionAfterSpace: true,
        runFn: () => {
            openConstruct("models");
            return success();
        },
    }),
    new Command({
        command: "updates",
        description: _td("construct|app_updates"),
        category: CommandCategories.actions,
        isEnabled: () => host.available,
        hideCompletionAfterSpace: true,
        runFn: () => {
            openConstruct("updates");
            return success();
        },
    }),
    new Command({
        command: "construct",
        description: _td("construct|changes"),
        category: CommandCategories.actions,
        isEnabled: () => host.available,
        hideCompletionAfterSpace: true,
        runFn: () => {
            openRegistry();
            return success();
        },
    }),
    new Command({
        command: "theme",
        description: _td("construct|theme"),
        category: CommandCategories.actions,
        isEnabled: () => panel.getSnapshot().enabled,
        hideCompletionAfterSpace: true,
        runFn: () => {
            panel.go({ name: "list" });
            return success();
        },
    }),
];
