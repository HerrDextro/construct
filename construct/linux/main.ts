/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, Notification, screen, type Tray } from "electron";

import { type AutoLaunch, getAutoLaunch, setAutoLaunch } from "./autolaunch.ts";
import { openDialog } from "./dialogs.ts";
import { Engine } from "./engine.ts";
import { askForKey, forgetKey } from "./keys.ts";
import {
    APP,
    buildFolder,
    currentBuild,
    getRepo,
    ICON,
    locateRepo,
    PROFILE,
    readPointer,
    toolEnvironment,
    VERSION,
    writePointer,
} from "./paths.ts";
import { StaticServer } from "./server.ts";
import { createTray, waitForTray } from "./tray.ts";
import { installPackage, Updater } from "./updater.ts";
import { hideFromSites, setUpContextMenu, setUpLinks, setUpPermissions } from "./web.ts";

/*
 * Construct on Linux: the window, the tray icon, and the bridge between the page and the engine. The Windows app in
 * ../shell does the same, and the page talks to both in the same way.
 */

/** How long a freshly built client gets to say it started before the previous build is restored. */
const STARTUP_GRACE_MS = 45_000;
/** Seen until the page has drawn something. As dark as the pictures it starts with, instead of white. */
const BACKDROP = "#0b0f0d";
const PORT = Number(process.env.CONSTRUCT_PORT) || 47110;
const ORIGIN = `http://localhost:${PORT}`;
const WINDOW_FILE = path.join(PROFILE, "window.json");
/** Started at login, to be in the tray until it is opened. */
const IN_BACKGROUND = process.argv.includes("--background");

interface Message {
    method?: string;
    params?: { provider?: string; mode?: AutoLaunch };
}

class MainWindow {
    private readonly window: BrowserWindow;
    private readonly server: StaticServer;
    private readonly engine: Engine;
    private readonly updater: Updater;
    private tray?: Tray;
    private active: string;
    private fallback?: string;
    private startupTimer?: NodeJS.Timeout;
    /** The window that shows the setup of the workshop, while it is running. */
    private setup?: BrowserWindow;
    private quitting = false;
    private toldAboutTray = false;

    public constructor(server: StaticServer, build: string) {
        this.server = server;
        this.active = build;
        this.engine = new Engine(
            (message) => this.post(message),
            (reason) => this.post({ event: "engine-exit", data: reason }),
        );
        this.updater = new Updater((status) => this.post({ event: "update", data: status }));

        this.window = new BrowserWindow({
            ...this.restoreBounds(),
            minWidth: 480,
            minHeight: 400,
            title: "Construct",
            icon: ICON,
            backgroundColor: BACKDROP,
            show: !IN_BACKGROUND,
            paintWhenInitiallyHidden: false, // else the page believes that it is seen
            webPreferences: {
                preload: path.join(APP, "preload.cjs"),
                autoplayPolicy: "no-user-gesture-required",
                spellcheck: true,
            },
        });
        this.window.setMenuBarVisibility(false);
        this.window.on("close", (event) => this.onClose(event));
        this.window.on("closed", () => app.quit()); // also with the setup or a popup still open
        this.window.on("page-title-updated", (_event, title) => this.tray?.setToolTip(title));
        app.on("before-quit", () => (this.quitting = true));

        const { webContents } = this.window;
        setUpPermissions(webContents.session, ORIGIN, this.window);
        webContents.on("render-process-gone", (_event, { reason }) => {
            if (reason !== "clean-exit") setTimeout(() => webContents.reload(), 1000);
        });
        ipcMain.on("message", (event, message: Message) => {
            // During single sign-on this window shows other sites. Only our own page may talk to the engine.
            const { senderFrame } = event;
            if (senderFrame && senderFrame === webContents.mainFrame && senderFrame.origin === ORIGIN) {
                this.onMessage(message);
            }
        });
        this.window.loadURL(ORIGIN).catch(() => {}); // it shows its own page about what went wrong
        void this.goToTray();
    }

    private async goToTray(): Promise<void> {
        if (IN_BACKGROUND) await waitForTray();
        this.tray = await createTray({
            open: () => this.reveal(),
            goBack: () => this.rollBack(),
            quit: () => app.quit(),
        });
        if (IN_BACKGROUND && !this.tray) this.window.showInactive(); // it could not be opened from anywhere
    }

    public reveal(): void {
        if (this.window.isMinimized()) this.window.restore();
        this.window.show();
        this.window.focus();
    }

    /** Handles window-level requests here and passes everything else to the engine untouched. */
    private onMessage(message: Message): void {
        const provider = message.params?.provider;
        switch (message.method) {
            case "shell.ready":
                clearTimeout(this.startupTimer);
                this.fallback = undefined;
                break;
            case "shell.reload":
                this.loadCurrentBuild();
                break;
            case "shell.setup":
                this.runSetup();
                break;
            case "shell.startUpdater":
                this.updater.start();
                break;
            case "shell.checkForUpdate":
                void this.updater.check();
                break;
            case "shell.installUpdate":
                void this.installUpdate();
                break;
            case "shell.reveal":
                this.reveal();
                break;
            case "shell.getAutoLaunch":
                this.postAutoLaunch();
                break;
            case "shell.setAutoLaunch":
                setAutoLaunch(message.params?.mode ?? "disabled", process.execPath);
                this.postAutoLaunch();
                break;
            case "shell.askForKey":
                void askForKey(this.window, provider ?? "anthropic").then((saved) => saved && this.onKeysChanged());
                break;
            case "shell.forgetKey":
                if (provider) void forgetKey(provider).then(() => this.onKeysChanged());
                break;
            default:
                if (getRepo()) void this.engine.send(message);
                else this.post({ event: "engine-missing" });
        }
    }

    private post(message: object): void {
        if (this.window.isDestroyed()) return;
        const { mainFrame } = this.window.webContents;
        if (mainFrame.origin === ORIGIN) mainFrame.send("message", message);
    }

    private postAutoLaunch(): void {
        this.post({ event: "auto-launch", data: getAutoLaunch() });
    }

    private onKeysChanged(): void {
        this.engine.restart();
        this.post({ event: "key-saved" });
    }

    /** Installs what agents need while showing how far that is, then loads the build it ends with. */
    private runSetup(): void {
        if (this.setup) {
            this.setup.show();
            return;
        }
        this.setup = openDialog(this.window, "setup", { title: "Setting up agents", height: 460, apart: true });
        this.setup.once("closed", () => (this.setup = undefined));
        // Not before it can show what the script says.
        this.setup.webContents.once("did-finish-load", () => this.startSetup(this.setup!));
    }

    private startSetup(progress: BrowserWindow): void {
        // A group of its own, so that cancelling also stops whatever it has started.
        const setup = spawn("bash", [path.join(APP, "setup-workshop.sh"), PROFILE, VERSION], {
            detached: true,
            env: toolEnvironment(),
            stdio: ["ignore", "pipe", "pipe"],
        });
        const tell = (data: object): void => {
            if (!progress.isDestroyed()) progress.webContents.send("data", data);
        };
        for (const output of [setup.stdout, setup.stderr]) {
            createInterface({ input: output }).on("line", (line) => tell({ line }));
        }
        setup.once("error", ({ message }) => tell({ line: message, failed: true }));
        setup.once("exit", (code) => {
            locateRepo();
            if (code !== 0) {
                tell({ failed: true });
                return;
            }
            if (!progress.isDestroyed()) progress.close();
            this.engine.restart(); // it may be from before the setup changed its source
            this.loadCurrentBuild();
        });
        const stop = (): void => {
            if (setup.pid && setup.exitCode === null && setup.signalCode === null) process.kill(-setup.pid);
        };
        app.once("will-quit", stop);
        progress.once("closed", () => {
            app.off("will-quit", stop);
            stop();
            if (!getRepo()) this.post({ event: "engine-missing" });
        });
    }

    private async installUpdate(): Promise<void> {
        const file = this.updater.package;
        if (!file || !existsSync(file)) return;
        const result = await installPackage(file);
        if (result === "installed") {
            app.relaunch();
            app.quit();
        } else if (result !== "cancelled") {
            const command = `sudo apt install ${file}`;
            const { response } = await dialog.showMessageBox(this.window, {
                type: "info",
                message: "Install the update from a terminal",
                detail: `Construct couldn't install it by itself. Run this, then quit Construct and open it again:\n\n${command}`,
                buttons: ["Copy the command", "Not now"],
                cancelId: 1,
            });
            if (response === 0) void clipboard.writeText(command);
        }
    }

    public loadCurrentBuild(): void {
        const latest = currentBuild();
        if (latest && latest !== this.active) {
            this.fallback = this.active;
            this.active = latest;
            this.server.serve(latest);
            clearTimeout(this.startupTimer);
            this.startupTimer = setTimeout(
                () => this.rollBack("The new build didn't start, so Construct went back to the last one."),
                STARTUP_GRACE_MS,
            );
        }
        this.window.webContents.reload();
    }

    private rollBack(reason?: string): void {
        clearTimeout(this.startupTimer);
        const { previous } = readPointer();
        const target = this.fallback ?? (previous && buildFolder(previous));
        this.fallback = undefined;
        if (!target || target === this.active || !existsSync(target)) {
            if (!reason) this.notify("There is no earlier build to go back to.");
            return;
        }
        if (getRepo()) writePointer(path.basename(target));
        this.active = target;
        this.server.serve(target);
        void this.window.loadURL(ORIGIN).catch(() => {});
        if (reason) this.notify(reason);
    }

    private notify(body: string): void {
        new Notification({ title: "Construct", body, icon: ICON }).show();
    }

    private onClose(event: Electron.Event): void {
        const goesToTray = !this.quitting && !!this.tray;
        const isFirst = goesToTray && !this.toldAboutTray;
        this.toldAboutTray ||= isFirst;
        if (this.window.isVisible()) this.saveBounds(); // it was saved before if it is in the tray
        if (goesToTray) {
            event.preventDefault(); // keep receiving messages in the tray
            this.window.hide();
        }
        if (isFirst) {
            this.notify("Construct is still running, so that messages keep arriving. Quit it from its tray icon.");
        }
    }

    private restoreBounds(): Electron.BrowserWindowConstructorOptions {
        const size = { width: 1280, height: 820 };
        try {
            const { bounds, maximized, toldAboutTray } = JSON.parse(readFileSync(WINDOW_FILE, "utf8"));
            this.toldAboutTray = toldAboutTray;
            if (maximized) {
                app.once("browser-window-created", (_event, window) => {
                    if (IN_BACKGROUND) window.once("show", () => window.maximize()); // it would show the window
                    else window.maximize();
                });
            }
            const { x, y, width, height } = screen.getDisplayMatching(bounds).workArea;
            const isVisible =
                bounds.x < x + width && bounds.x + bounds.width > x && bounds.y < y + height && bounds.y >= y;
            return isVisible ? bounds : size;
        } catch {
            return size; // not saved yet
        }
    }

    private saveBounds(): void {
        const state = {
            bounds: this.window.getNormalBounds(),
            maximized: this.window.isMaximized(),
            toldAboutTray: this.toldAboutTray,
        };
        writeFileSync(WINDOW_FILE, JSON.stringify(state));
    }
}

/** Makes keys work, by way of a menu that is never shown. */
function setShortcuts(window: MainWindow): void {
    const menu = Menu.buildFromTemplate([
        {
            label: "Construct",
            submenu: [
                { label: "Reload", accelerator: "Ctrl+R", click: () => window.loadCurrentBuild() },
                { role: "resetZoom" },
                { role: "zoomIn" },
                { role: "zoomIn", accelerator: "Ctrl+=" },
                { role: "zoomOut" },
                { role: "togglefullscreen", accelerator: "F11" },
                { role: "toggleDevTools", accelerator: "Ctrl+Shift+I" },
                { role: "quit", accelerator: "Ctrl+Q" },
            ],
        },
    ]);
    Menu.setApplicationMenu(menu);
}

async function open(): Promise<void> {
    await app.whenReady();
    locateRepo();
    const build = currentBuild();
    if (!build) {
        throw new Error("Construct hasn't been built yet. In its source folder, run:\n\npnpm construct build");
    }
    const server = new StaticServer(PORT, build);
    await server.start().catch((error: Error) => {
        throw new Error(`Construct needs port ${PORT}, which is in use.\n\n${error.message}`);
    });
    app.on("web-contents-created", (_event, contents) => {
        setUpLinks(contents, ORIGIN);
        setUpContextMenu(contents);
    });
    Menu.setApplicationMenu(null); // else the window comes with Electron's own
    const window = new MainWindow(server, build);
    setShortcuts(window);
    app.on("second-instance", () => window.reveal());
}

mkdirSync(PROFILE, { recursive: true, mode: 0o700 });
app.setPath("userData", path.join(PROFILE, "browser"));
hideFromSites();
// Messages must keep arriving, and timers firing, while the window is hidden in the tray. The window's own option for
// this, backgroundThrottling, would also have it go on drawing what nobody sees.
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-features", "IntensiveWakeUpThrottling");
if (process.env.CONSTRUCT_DEBUG_PORT) {
    app.commandLine.appendSwitch("remote-debugging-port", String(Number(process.env.CONSTRUCT_DEBUG_PORT)));
}
if (app.requestSingleInstanceLock()) {
    open().catch((error: Error) => {
        dialog.showErrorBox("Construct", error.message);
        app.exit(1);
    });
} else {
    app.quit();
}
