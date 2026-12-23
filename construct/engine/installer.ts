/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { buildDeb } from "./deb.ts";
import { ROOT, STATE_DIR } from "./git.ts";

const SHELL_PROJECT = path.join(ROOT, "construct/shell");
const INNO_VERSION = "6.7.3";
const INNO_SHA256 = "f780898e402ff80612cc8d9fcb8c6e02932bd1cb4c900ffdaa31f9341cfb49f4";

const run = (command: string, args: string[]): void => void execFileSync(command, args, { stdio: "inherit" });

/** Publishes the Windows app. Given a release's version it updates itself and includes .NET, for PCs without it. */
export function publishShell(output: string, release?: string): void {
    const extra = release ? ["--self-contained", "true", `-p:Version=${release}`] : [];
    run("dotnet", ["publish", SHELL_PROJECT, "-c", "Release", "-o", output, "--nologo", "-v", "quiet", ...extra]);
}

/** Fetches the Inno Setup compiler from NuGet, which has it as a plain archive that needs no installing. */
async function innoSetup(): Promise<string> {
    const folder = path.join(STATE_DIR, "tools", `inno-${INNO_VERSION}`);
    const compiler = path.join(folder, "tools/ISCC.exe");
    const isThere = await fs.stat(compiler).catch(() => null);
    if (isThere) return compiler;

    const url = `https://api.nuget.org/v3-flatcontainer/tools.innosetup/${INNO_VERSION}/tools.innosetup.${INNO_VERSION}.nupkg`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not download Inno Setup: ${response.status}`);
    const archive = Buffer.from(await response.arrayBuffer());
    if (createHash("sha256").update(archive).digest("hex") !== INNO_SHA256) {
        throw new Error("The Inno Setup download is not the file that was expected.");
    }
    await fs.mkdir(folder, { recursive: true });
    const file = path.join(folder, "package.zip");
    await fs.writeFile(file, archive);
    // Windows' own tar reads zip files. The one that comes with Git does not.
    run(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32/tar.exe"), ["-xf", file, "-C", folder]);
    return compiler;
}

/** Packs a web build and this system's app into one installer, and returns where it is. */
export async function buildInstaller(webBuild: string, version: string): Promise<string> {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("The version must look like 1.2.3");
    if (process.platform === "linux") return buildDeb(webBuild, version);
    const app = path.join(STATE_DIR, "installer/app");
    const output = path.join(STATE_DIR, "installer");
    await fs.rm(app, { recursive: true, force: true });
    publishShell(app, version);
    await fs.cp(path.join(STATE_DIR, "builds", webBuild), path.join(app, "web"), { recursive: true });
    run(await innoSetup(), [
        "/Qp",
        `/DVersion=${version}`,
        `/DApp=${app}`,
        `/DSource=${ROOT}`,
        `/DOutput=${output}`,
        path.join(ROOT, "construct/installer/construct.iss"),
    ]);
    return path.join(output, "ConstructSetup.exe");
}
