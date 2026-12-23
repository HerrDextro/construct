/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { build } from "rolldown";

import { ROOT, STATE_DIR } from "./git.ts";

const LINUX_APP = path.join(ROOT, "construct/linux");

/** Take the checksums from the release's SHASUMS256.txt. The version is in construct/linux/tsconfig.json too. */
const ELECTRON = {
    version: "45.8.2",
    app: ["electron-v45.8.2-linux-x64.zip", "fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3"],
    types: ["electron.d.ts", "a5d2e8ee8538632f00bfccca67c7d2454f2da9804352f6ac690e22c9f1db8151"],
} as const;

/** What Electron needs of the system, and what the setup of the workshop uses. */
const DEPENDS = [
    "libgtk-3-0t64 | libgtk-3-0",
    "libnotify4",
    "libnss3",
    "libxss1",
    "libxtst6",
    "libatspi2.0-0t64 | libatspi2.0-0",
    "libuuid1",
    "libsecret-1-0",
    "libgbm1",
    "libasound2t64 | libasound2",
    "xdg-utils",
    "dbus-bin | dbus",
    "git",
    "curl",
    "xz-utils",
];

const DESKTOP_ENTRY = `[Desktop Entry]
Type=Application
Name=Construct
Comment=A Matrix chat client that you can change by asking it to
Exec=/opt/construct/construct
Icon=construct
StartupWMClass=construct
Categories=Network;InstantMessaging;Chat;
`;

const run = (command: string, args: string[]): void => void execFileSync(command, args, { stdio: "inherit" });

/** Downloads a file of Electron's unless it is here already, and returns where it is. */
async function electronFile([name, sha256]: readonly [string, string]): Promise<string> {
    const folder = path.join(STATE_DIR, "tools", `electron-${ELECTRON.version}`);
    const file = path.join(folder, name);
    const isRight = (content: Uint8Array): boolean => createHash("sha256").update(content).digest("hex") === sha256;
    const existing = await fs.readFile(file).catch(() => undefined);
    if (existing && isRight(existing)) return file;

    const response = await fetch(`https://github.com/electron/electron/releases/download/v${ELECTRON.version}/${name}`);
    if (!response.ok) throw new Error(`Could not download Electron: ${response.status}`);
    const content = Buffer.from(await response.arrayBuffer());
    if (!isRight(content)) throw new Error("The Electron download is not the file that was expected.");
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(file, content);
    return file;
}

/** Typechecks the Linux app, on any system. */
export async function typecheckLinuxApp(): Promise<void> {
    await electronFile(ELECTRON.types);
    const compiler = path.join(ROOT, "apps/web/node_modules/@typescript/native/bin/tsc");
    run(process.execPath, [compiler, "-p", LINUX_APP]);
}

/** Makes one JavaScript file of the Linux app, so that it doesn't have to be translated every time it starts. */
async function bundleLinuxApp(output: string): Promise<void> {
    await build({
        input: path.join(LINUX_APP, "main.ts"),
        platform: "node",
        external: ["electron"],
        output: { file: output, format: "esm" },
        logLevel: "warn",
    });
}

/** Packs a web build and the Linux app into a package for Debian, Ubuntu and what is based on them. */
export async function buildDeb(webBuild: string, version: string): Promise<string> {
    // Not in the source's own folder: on a Windows drive in WSL, files can't have the permissions they need.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "construct-deb-"));
    try {
        const installed = path.join(root, "opt/construct");
        const app = path.join(installed, "resources/app");
        const share = path.join(root, "usr/share");
        const icon = path.join(ROOT, "construct/assets/icon.png");
        const write = async (file: string, content: string): Promise<void> => {
            await fs.mkdir(path.dirname(file), { recursive: true });
            await fs.writeFile(file, content);
        };

        await fs.mkdir(installed, { recursive: true });
        run("unzip", ["-q", await electronFile(ELECTRON.app), "-d", installed]);
        await fs.rename(path.join(installed, "electron"), path.join(installed, "construct"));
        await fs.rm(path.join(installed, "resources/default_app.asar"));

        await fs.cp(LINUX_APP, app, { recursive: true, filter: (file) => !/\.ts$|tsconfig\.json$/.test(file) });
        await bundleLinuxApp(path.join(app, "main.js"));
        await fs.cp(path.join(STATE_DIR, "builds", webBuild), path.join(app, "web"), { recursive: true });
        await fs.copyFile(icon, path.join(app, "icon.png"));
        const manifest = JSON.parse(await fs.readFile(path.join(app, "package.json"), "utf8"));
        await write(path.join(app, "package.json"), JSON.stringify({ ...manifest, version, main: "main.js" }));

        await write(path.join(share, "applications/construct.desktop"), DESKTOP_ENTRY);
        await fs.mkdir(path.join(share, "icons/hicolor/512x512/apps"), { recursive: true });
        await fs.copyFile(icon, path.join(share, "icons/hicolor/512x512/apps/construct.png"));
        await fs.mkdir(path.join(share, "doc/construct"), { recursive: true });
        await fs.copyFile(path.join(ROOT, "LICENSE-AGPL-3.0"), path.join(share, "doc/construct/copyright"));
        await fs.mkdir(path.join(root, "usr/bin"));
        await fs.symlink("/opt/construct/construct", path.join(root, "usr/bin/construct"));

        run("find", [root, "-type", "d", "-exec", "chmod", "755", "{}", "+"]);
        run("find", [app, share, "-type", "f", "-exec", "chmod", "644", "{}", "+"]);
        // Chromium's sandbox needs either this or a right that Ubuntu no longer gives to programs it doesn't know.
        await fs.chmod(path.join(installed, "chrome-sandbox"), 0o4755);

        const size = execFileSync("du", ["-sk", root], { encoding: "utf8" }).split("\t")[0];
        const control = {
            "Package": "construct",
            "Version": version,
            "Architecture": "amd64",
            "Maintainer": "HerrDextro <142605719+HerrDextro@users.noreply.github.com>",
            "Installed-Size": size,
            "Depends": DEPENDS.join(", "),
            "Recommends": "pkexec | policykit-1, gnome-keyring | kwalletmanager",
            "Section": "net",
            "Priority": "optional",
            "Homepage": "https://github.com/HerrDextro/construct",
            "Description": "Matrix chat client that you can change by asking it to",
        };
        const lines = Object.entries(control).map(([field, value]) => `${field}: ${value}\n`);
        await write(path.join(root, "DEBIAN/control"), lines.join(""));

        const output = path.join(STATE_DIR, "installer/Construct.deb");
        await fs.mkdir(path.dirname(output), { recursive: true });
        run("dpkg-deb", ["--root-owner-group", "-Zxz", "--build", root, output]);
        return output;
    } finally {
        await fs.rm(root, { recursive: true, force: true });
    }
}
