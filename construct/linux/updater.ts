/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { isOlder, isRelease, PROFILE, VERSION, workshopIsBehind } from "./paths.ts";

const ASSET = "Construct.deb";
const FIRST_CHECK_MS = 30_000;
const INTERVAL_MS = 60 * 60 * 1000;

/** Where releases are looked up. Overridable so that tests do not need a real one. */
const SOURCE = process.env.CONSTRUCT_RELEASE_URL ?? "https://api.github.com/repos/HerrDextro/construct/releases/latest";

/** `AppUpdate` in the page's protocol.ts. */
interface Status {
    status: "idle" | "unsupported" | "checking" | "none" | "downloading" | "ready" | "error";
    version?: string;
    notes?: string;
    detail?: string;
}

interface Release {
    tag_name: string;
    body?: string;
    assets: { name: string; digest?: string; browser_download_url: string }[];
}

async function matches(file: string, digest: string): Promise<boolean> {
    const hash = createHash("sha256");
    await pipeline(createReadStream(file), hash);
    return `sha256:${hash.digest("hex")}` === digest;
}

/** Fetches the package unless it is there already, and makes sure it is the file GitHub says it is. */
async function download(asset: Release["assets"][number], version: string): Promise<string> {
    if (!asset.digest?.startsWith("sha256:")) throw new Error("The release has no checksum.");
    const folder = path.join(PROFILE, "updates");
    await mkdir(folder, { recursive: true });
    const target = path.join(folder, `construct-${version}.deb`);
    if (existsSync(target) && (await matches(target, asset.digest))) return target;

    for (const old of await readdir(folder)) await rm(path.join(folder, old), { force: true });
    const partial = `${target}.partial`;
    const response = await fetch(asset.browser_download_url);
    if (!response.ok || !response.body) throw new Error(`The download failed: ${response.status}`);
    await pipeline(Readable.fromWeb(response.body as any), createWriteStream(partial)); // two types for the same stream
    if (!(await matches(partial, asset.digest))) throw new Error("The download is damaged.");
    await rename(partial, target);
    return target;
}

/**
 * Finds newer releases on GitHub and downloads them in the background. The page decides what to tell the user: every
 * change is reported to it.
 */
export class Updater {
    private readonly report: (status: object) => void;
    private status: Status = { status: isRelease ? "idle" : "unsupported" };
    private started = false;
    private checking = false;
    /** The downloaded package, once there is one. */
    public package?: string;

    public constructor(report: (status: object) => void) {
        this.report = report;
    }

    /** Called whenever the page loads. Tells it how things stand, and starts looking if this is the first time. */
    public start(): void {
        this.set(this.status);
        if (this.started || !isRelease) return;
        this.started = true;
        setTimeout(() => void this.check(), FIRST_CHECK_MS);
        setInterval(() => void this.check(), INTERVAL_MS);
    }

    public async check(): Promise<void> {
        if (!isRelease || this.checking) return;
        this.checking = true;
        try {
            this.set({ status: "checking" });
            const response = await fetch(SOURCE, { headers: { "User-Agent": `Construct/${VERSION}` } });
            if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
            const release: Release = await response.json();
            const version = release.tag_name.replace(/^v/, "");
            if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("The release has no proper version.");
            if (!isOlder(VERSION, version)) return this.set({ status: "none" });

            const asset = release.assets.find(({ name }) => name === ASSET);
            if (!asset) throw new Error("The release has nothing for Linux yet.");
            this.set({ status: "downloading", version, notes: release.body });
            this.package = await download(asset, version);
            this.set({ status: "ready", version, notes: release.body });
        } catch (error) {
            // Being offline, a release still being uploaded, a full disk: all are fine to try again in an hour.
            this.set({ status: "error", detail: (error as Error).message });
        } finally {
            this.checking = false;
        }
    }

    private set(status: Status): void {
        this.status = status;
        this.report({ ...status, current: VERSION, needsPassword: true, workshopIsBehind: workshopIsBehind() });
    }
}

/**
 * Installs a package, for which the desktop asks for the password. `unavailable` if it has no way to ask, as in WSL,
 * and `cancelled` if the user would rather not.
 */
export function installPackage(file: string): Promise<"installed" | "cancelled" | "unavailable" | "failed"> {
    return new Promise((resolve) => {
        const child = spawn("pkexec", ["apt-get", "install", "--yes", file], { stdio: "ignore" });
        child.once("error", () => resolve("unavailable"));
        // 126 and 127 are pkexec's own: the question was dismissed, or could not be asked.
        const meaning = { 0: "installed", 126: "cancelled", 127: "unavailable" } as const;
        child.once("exit", (code) => resolve(meaning[code as keyof typeof meaning] ?? "failed"));
    });
}
