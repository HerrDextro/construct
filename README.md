<p align="center">
    <img src="construct/assets/banner.svg" alt="Construct" width="720">
</p>

Construct is a Matrix chat client that you can change by asking it to. It is named after the white loading room in _The Matrix_, where you say what you need and it appears.

```
/summon catch me up on what I missed here
/summon I want notifications to arrive 15 to 75 minutes late, so I seem less online
```

The first gets you an answer. The second gets you a new feature, built into your client, with a switch to turn it off again.

## Install

**[Download Construct for Windows](https://github.com/HerrDextro/construct/releases/latest/download/ConstructSetup.exe)**, open it, and sign in with your Matrix account. That's all.

Windows may warn that the publisher is unknown, because the installer isn't signed. Choose _More info_ → _Run anyway_ if you trust it.

Construct tells you when there is a new version and installs it when you say so.

## What you get

- **Everything in Element.** Construct is built on Element Web, so encryption, calls, threads and spaces all work.
- **`/summon`.** Ask about the conversation, or ask for a change to the client itself.
- **Message select.** Click a message in a busy room and it stays within reach, with its buttons showing, however fast new ones come in. Press Esc to let go.
- **A list of every change.** Click the rabbit in the side panel to see what has been changed over Element, line by line. Switch features on and off, or remove them completely.
- **Element updates that keep your changes.** Construct shows whether a new Element release clashes with anything you've added before you take it.
- **Themes for every part of it.** Pick a look, start from one colour, or point at something and choose its colour. Settings → Appearance → _Make or get themes_.
- **A theme gallery.** Get [themes other people made](construct/gallery) without leaving the app, and send in your own.
- **No Electron.** It uses the browser engine that Windows already has.

Searching inside encrypted rooms isn't available, as in Element's web version.

## Agents

Agents run on Claude and need an [Anthropic API key](https://platform.claude.com/settings/keys), which you pay Anthropic for by use. Construct asks for it the first time and stores it encrypted for your Windows account.

The first time you use an agent, Construct also offers to set up its workshop: the source code and the tools to build it, about 4 GB.

What leaves your PC: when you ask about a conversation, its recent messages are sent to Anthropic, including those from encrypted rooms. Requests for features never include any messages.

## Build it yourself

You need Windows, [Node.js](https://nodejs.org) 24, [pnpm](https://pnpm.io) 12 and the [.NET 10 SDK](https://dotnet.microsoft.com/download).

```sh
git clone --config core.longpaths=true --config core.autocrlf=false https://github.com/HerrDextro/construct
cd construct
git branch upstream origin/upstream
pnpm install
pnpm construct install
```

This puts Construct in your Start menu. To change it with your own tools instead of `/summon`, read [CONSTRUCT.md](CONSTRUCT.md).

## License

Construct is based on [Element Web](https://github.com/element-hq/element-web), copyright Element Creations Ltd. and contributors, and is available under the [AGPL-3.0](LICENSE-AGPL-3.0). It is not affiliated with Element, Anthropic or the Matrix.org Foundation.
