/*
Copyright 2026 HerrDextro

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";

const TYPES: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".pdf": "application/pdf",
};

/**
 * Serves one build of the web app on localhost. A real HTTP origin, because Element's service worker (which
 * authenticates media downloads) only works on one, and because homeservers send people back to it after signing in.
 * It serves static files only: the engine is reachable solely through the window's own channel, never over HTTP.
 */
export class StaticServer {
    private readonly port: number;
    private root: string;

    public constructor(port: number, root: string) {
        this.port = port;
        this.root = root;
    }

    /** Switches builds. Only call this when about to reload: an open page still wants its own old chunks. */
    public serve(root: string): void {
        this.root = root;
    }

    /**
     * Listens on both addresses that `localhost` can mean. With only one, another account on this PC could take the
     * other and have its own page run in the client's place.
     */
    public async start(): Promise<void> {
        await this.listen("127.0.0.1");
        await this.listen("::1").catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "EADDRNOTAVAIL" && error.code !== "EAFNOSUPPORT") throw error; // no IPv6 here
        });
    }

    private listen(host: string): Promise<Server> {
        const server = createServer((request, response) => void this.respond(request, response));
        return new Promise((resolve, reject) => {
            server.once("error", reject);
            server.listen(this.port, host, () => resolve(server));
        });
    }

    private async respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
        try {
            const url = new URL(request.url ?? "/", "http://localhost");
            let requested = decodeURIComponent(url.pathname).slice(1);
            if (requested === "" || requested.endsWith("/")) requested += "index.html";
            const file = path.resolve(this.root, requested);
            // Checked so that another site cannot reach this through a name of its own that points at this PC.
            const known = request.headers.host === `localhost:${this.port}`;
            const readable = request.method === "GET" || request.method === "HEAD";
            const inside = file.startsWith(this.root + path.sep);
            const info = known && readable && inside ? await stat(file).catch(() => undefined) : undefined;
            if (!info?.isFile()) {
                response.writeHead(404).end();
                return;
            }
            response.writeHead(200, {
                "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
                "Content-Length": info.size,
                // Bundle paths contain a hash of their content; everything else can change with the next build.
                "Cache-Control": requested.startsWith("bundles/") ? "public, max-age=31536000, immutable" : "no-cache",
                // Stop widgets from framing the client itself, where they would run with its permissions.
                "Content-Security-Policy": "frame-ancestors 'self'",
                "X-Content-Type-Options": "nosniff",
            });
            if (request.method === "HEAD") response.end();
            else await pipeline(createReadStream(file), response);
        } catch {
            // The page went away mid-request, or asked for something that cannot be a file.
            response.destroy();
        }
    }
}
