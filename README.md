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

**Windows:** [download the installer](https://github.com/HerrDextro/construct/releases/latest/download/ConstructSetup.exe), open it, and sign in with your Matrix account. Windows warns you that it doesn't know the installer, because few people have downloaded it and it isn't signed. Choose _More info_ → _Run anyway_ if you trust it. [Why this happens, and how to check the file](https://herrdextro.github.io/construct/#windows-warning).

**Linux:** [download the package](https://github.com/HerrDextro/construct/releases/latest/download/Construct.deb) for Ubuntu, Debian, Mint and others like them, on a 64-bit Intel or AMD PC. Install it with `sudo apt install ./Construct.deb`, and open Construct from your apps or by typing `construct`.

Construct tells you when there is a new version and installs it when you say so. On Windows it can also do that by itself while you're away: click the rabbit in the side panel, then _Updates_.

## What you get

- **Everything in Element.** Construct is built on Element Web, so encryption, calls, threads and spaces all work.
- **`/summon`.** Ask about the conversation, how something in Construct works, or for a change to the client itself.
- **Message select.** Click a message in a busy room and it stays within reach, with its buttons showing, however fast new ones come in. Press Esc to let go.
- **A list of every change.** Click the rabbit in the side panel to see what has been changed over Element, line by line. Switch features on and off, or remove them completely.
- **Element updates that keep your changes.** Construct shows whether a new Element release clashes with anything you've added before you take it.
- **Themes for every part of it.** Pick a look, start from one colour, or point at something and choose its colour. Settings → Appearance → _Make or get themes_.
- **A theme gallery.** Get [themes other people made](construct/gallery) without leaving the app, and send in your own.
- **Recipes.** Get [features other people came up with](construct/recipes), built by your own agent. Share yours too.
- **Any model you like.** Claude, GPT, Gemini, OpenRouter, one that runs on your own PC, or anything else that speaks OpenAI's format.
- **Light on Windows.** It uses the browser engine that Windows already has. Linux has none that can do calls, so there it brings its own.

Searching inside encrypted rooms isn't available, as in Element's web version.

## Agents

Agents need a model. Click the rabbit and choose one under _Models_: one for answering, and one for building, which works best with the strongest you have.

| Provider                                                                             | What you need                                                            |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| [Anthropic](https://platform.claude.com/settings/keys) (Claude), what it starts with | An API key                                                               |
| [OpenAI](https://platform.openai.com/api-keys) (GPT)                                 | An API key                                                               |
| [Google](https://aistudio.google.com/apikey) (Gemini)                                | An API key                                                               |
| [OpenRouter](https://openrouter.ai/settings/keys), which has nearly all of them      | An API key                                                               |
| [Ollama](https://ollama.com), on your own PC                                         | Nothing. Small models can answer questions, but are rarely able to build |
| Another service, such as Groq, Mistral or LM Studio                                  | Its address, and a key if it wants one                                   |

You pay the provider for what you use. An API key is not the same as a subscription to ChatGPT or Claude. Construct never shows keys to the page that runs your chats. It stores them encrypted for your Windows account, or in your keyring on Linux. A Linux desktop without a keyring keeps them in a file that only you can read.

The first time you use an agent, Construct also offers to set up its workshop: the source code and the tools to build it, about 4 GB.

What leaves your PC: when you ask about a conversation, its recent messages are sent to the provider you chose for answering, including those from encrypted rooms. With Ollama they stay on your PC, unless you pick one of its cloud models. Requests for features never include any messages.

## Recipes

Installing strangers' code into the program that reads your messages is a bad idea, so Construct shares descriptions instead. You read what a feature does in plain English, and your own agent builds it. It can't run commands, and can only edit the client's own files. A second agent then compares the code to the recipe, and if it finds anything that you weren't told about, you decide before it is used.

That lowers the risk, but nothing makes it zero. Read a recipe before you build it, as you would with anything else from the internet.

## Build it yourself

You need [Node.js](https://nodejs.org) 24 or newer and [pnpm](https://pnpm.io) 12. On Windows you also need the [.NET 10 SDK](https://dotnet.microsoft.com/download).

```sh
git clone --config core.longpaths=true --config core.autocrlf=false https://github.com/HerrDextro/construct
cd construct
git branch upstream origin/upstream
pnpm install
pnpm construct install
```

This puts Construct in your Start menu. On Linux it makes a package, and tells you how to install it. To change it with your own tools instead of `/summon`, read [CONSTRUCT.md](CONSTRUCT.md).

## License

Construct is based on [Element Web](https://github.com/element-hq/element-web), copyright Element Creations Ltd. and contributors, and is available under the [AGPL-3.0](LICENSE-AGPL-3.0). It is not affiliated with Element, Anthropic or the Matrix.org Foundation.
