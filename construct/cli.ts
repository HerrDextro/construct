/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * `pnpm construct <command>`: the same engine the client uses, from a terminal. This is how to work on Construct from
 * Claude Code or T3 Code, and how to repair it if the client itself will not start.
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { activate, buildPackages, buildWeb, StepError, test, typecheck } from "./engine/build.ts";
import { typecheckLinuxApp } from "./engine/deb.ts";
import { ROOT, STATE_DIR } from "./engine/git.ts";
import { Jobs } from "./engine/jobs.ts";
import { buildInstaller, publishShell } from "./engine/installer.ts";
import { readRegistry } from "./engine/registry.ts";
import { checkForUpdate } from "./engine/update.ts";

const EXE = process.platform === "linux" ? "construct" : path.join(STATE_DIR, "shell", "Construct.exe");

async function build(): Promise<void> {
    await buildPackages();
    const name = await buildWeb();
    await activate(name);
    console.log(`Built ${name}. Reload Construct (Ctrl+R) to use it.`);
}

/** Puts Construct in the Start menu and on the desktop. */
function createShortcuts(): void {
    const script = `
        $shell = New-Object -ComObject WScript.Shell
        foreach ($folder in 'Programs', 'Desktop') {
            $link = $shell.CreateShortcut((Join-Path $shell.SpecialFolders.Item($folder) 'Construct.lnk'))
            $link.TargetPath = $env:CONSTRUCT_EXE
            $link.Arguments = '--repo "' + $env:CONSTRUCT_ROOT + '"'
            $link.WorkingDirectory = $env:CONSTRUCT_ROOT
            $link.Save()
        }`;
    execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
        stdio: "inherit",
        env: { ...process.env, CONSTRUCT_EXE: EXE, CONSTRUCT_ROOT: ROOT },
    });
}

function runJob(start: (jobs: Jobs) => { id: string }): Promise<void> {
    return new Promise((resolve, reject) => {
        let lastStep: string | undefined;
        const jobs = new Jobs((job) => {
            if (job.step && job.step !== lastStep) console.log(`  ${(lastStep = job.step)}`);
            if (job.status === "running") return;
            console.log(`\n${job.messages.at(-1)!.text}`);
            if (job.status === "failed") reject(new Error("Failed"));
            else resolve();
        });
        start(jobs);
    });
}

const commands: Record<string, { help: string; run: (args: string[]) => Promise<void> | void }> = {
    install: {
        help: "Build everything and add Construct to the Start menu and desktop",
        run: async () => {
            await build();
            if (process.platform === "linux") {
                const { build } = JSON.parse(fs.readFileSync(path.join(STATE_DIR, "current.json"), "utf8"));
                const file = await buildInstaller(build, "0.0.0");
                console.log(`Now run: sudo apt install ${file}\nThen open it with: pnpm construct start`);
                return;
            }
            publishShell(path.dirname(EXE));
            createShortcuts();
            console.log("Construct is installed. Open it from the Start menu.");
        },
    },
    installer: {
        help: "Make ConstructSetup.exe, or Construct.deb on Linux, to share: installer <version>",
        run: async ([version = "0.0.0"]) => {
            await buildPackages();
            console.log(`Made ${await buildInstaller(await buildWeb(), version)}`);
        },
    },
    start: {
        help: "Open Construct",
        run: () => spawn(EXE, ["--repo", ROOT], { detached: true, stdio: "ignore" }).unref(),
    },
    build: { help: "Build the client and make it current", run: build },
    check: {
        help: "Typecheck and run Construct's tests",
        run: async () => {
            await buildPackages(); // both need these, and a fresh clone does not have them
            await Promise.all([typecheck(), typecheckLinuxApp(), test()]);
            console.log("All good.");
        },
    },
    summon: {
        help: "Have an agent add or change a feature: summon <what you want>",
        run: (args) => runJob((jobs) => jobs.summon(args.join(" "))),
    },
    changes: {
        help: "List what has been changed over Element",
        run: async () => {
            const { base, entries, totals } = await readRegistry();
            console.log(`Element ${base.tag}`);
            for (const entry of entries) {
                const files = new Set(entry.changes.flatMap((change) => change.files.map((file) => file.path))).size;
                const removed = entry.state === "removed" ? " (removed)" : "";
                console.log(`  ${entry.id.slice(0, 28).padEnd(28)} ${entry.name}${removed}, ${files} files`);
            }
            console.log(`${totals.files} files differ from Element: +${totals.added} -${totals.removed}`);
        },
    },
    remove: {
        help: "Take a feature's code out: remove <id>",
        run: ([id]) => new Jobs(() => {}).setInstalled(id, false),
    },
    restore: {
        help: "Put a removed feature back: restore <id>",
        run: ([id]) => new Jobs(() => {}).setInstalled(id, true),
    },
    rollback: {
        help: "Go back to the previous build",
        run: () => {
            const pointer = path.join(STATE_DIR, "current.json");
            const { previous } = JSON.parse(fs.readFileSync(pointer, "utf8"));
            if (!previous) throw new Error("There is no earlier build to go back to.");
            fs.writeFileSync(pointer, JSON.stringify({ build: previous, previous: null }));
            console.log(`Back to ${previous}. Reload Construct to use it.`);
        },
    },
    updates: {
        help: "See whether there is a newer Element, and whether it fits your changes",
        run: async () => {
            const { current, latest, conflicts, notes } = await checkForUpdate();
            if (!latest) return console.log(`Up to date with Element ${current}.`);
            console.log(`Element ${latest} is out (you are on ${current}).\n`);
            for (const note of notes) console.log(`  - ${note}`);
            console.log(conflicts.length ? "\nThese clash with your changes:" : "\nNothing clashes with your changes.");
            for (const { path, features } of conflicts) console.log(`  ${path} (${features.join(", ")})`);
            console.log(`\nTo take it: pnpm construct update ${latest}`);
        },
    },
    update: {
        help: "Merge an Element release: update <tag>",
        run: ([tag]) => runJob((jobs) => jobs.upgrade(tag)),
    },
};

const [name, ...args] = process.argv.slice(2);
const command = Object.hasOwn(commands, name ?? "") ? commands[name] : undefined;
if (!command) {
    console.log("Usage: pnpm construct <command>\n");
    for (const [key, { help }] of Object.entries(commands)) console.log(`  ${key.padEnd(10)} ${help}`);
    process.exitCode = name ? 1 : 0;
} else {
    try {
        await command.run(args);
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        if (error instanceof StepError) console.error(`\n${error.output}`);
        process.exitCode = 1;
    }
}
