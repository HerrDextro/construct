# Working on Construct

Construct is a Matrix client built on [Element Web](https://github.com/element-hq/element-web), plus a workshop that lets
its user change it from inside. This file is for whoever is changing it: an agent summoned from the chat, an agent in
T3 Code or Claude Code, or a person. [AGENTS.md](./AGENTS.md) is Element's own guide and covers code style and tests. What
it says about `apps/desktop` no longer applies: that was Element's Electron app, which Construct replaced.

## Where things are

| Path                                | What                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------- |
| `apps/web/src/construct/features/`  | Features, one folder each. **New ones go here.**                                |
| `apps/web/src/construct/`           | What features stand on: toggles, `/summon`, the agent dock, the list of changes |
| `apps/web/src/`                     | Element's app. Change it only where a feature has to hook in                    |
| `construct/config.json`             | Element's config: name, default theme, homeserver                               |
| `construct/themes/`                 | Themes that come with it. See its README                                        |
| `construct/gallery/`                | Themes that people can get from inside the app, without a new release           |
| `construct/assets/backgrounds/`     | Pictures for signing in, starting up, the home screen and wallpapers            |
| `apps/web/src/construct/themes/`    | What a theme is: turning a few colours into all of Element's                    |
| `construct/recipes/`                | Descriptions of features that people's own agents can build. See its README     |
| `construct/providers.json`          | Who runs the models that people can choose from                                 |
| `construct/agents.json`, `prompts/` | Which model does what unless the user chose another, and what it is told        |
| `construct/engine/`                 | Node process that runs agents, builds, and reads the change registry from git   |
| `construct/manual.md`               | How to use Construct, for agents that are asked about it. **Keep it right**     |
| `construct/shell/`                  | The Windows app: a WebView2 window, tray icon and notifications, in C#          |
| `construct/linux/`                  | The Linux app: the same in Electron, in TypeScript                              |
| `construct/site/`                   | The website, herrdextro.github.io/construct. Plain HTML, nothing to build       |
| `.construct/`                       | Builds, caches and job history. Not in git, and not to be edited by hand        |

## Adding a feature

Make `apps/web/src/construct/features/<id>/index.ts` and export a `Feature` called `feature` (see `features.ts`):

```ts
export const feature: Feature = {
    id: "quiet-hours", // same as the folder
    name: "Quiet hours",
    description: "One sentence for the person deciding whether to have this on.",
    start: () => {
        // Turn it on. Return a function that turns it off and leaves nothing behind.
        return () => {};
    },
};
```

The folder is found by itself, so there is no list to add it to. That is all it takes to get a switch in the list of changes (the rabbit in the side panel). The switch works at once,
without a reload, so `start` and what it returns must work at any time, more than once. `start` runs before the user is
logged in: `MatrixClientPeg.get()` can still be null, and must not be called until it is needed.

Features are on by default. Everyone who installs a release gets this code too, so set `onByDefault: false` on whatever
would surprise a stranger.

`features/message-select` is a complete example.

**The manual.** Put a `manual.md` next to `index.ts` that says how to use the feature: where it is, what to click or type,
and what can be adjusted. A few lines are enough. Agents get it together with `construct/manual.md` when someone asks how
Construct works. When you change how something is used, change what the manual says about it in the same commit. Without a
page, agents only know the feature's name and description.

**Hooking into Element.** Prefer what needs no change to Element's files: the dispatcher (`dispatcher/dispatcher`),
stores and `MatrixClientPeg` events, `SettingsStore`, module API, DOM events and CSS. When you do have to edit an Element
file, keep it to a line or two that calls into the feature's folder, and make it do nothing while the feature is off.
Every changed line is one that can clash with the next Element release.

**Settings.** If a feature has something to adjust, keep it in the feature's own `localStorage` key and give it sensible
defaults. For CSS, import a `.css` file from the feature, and use Element's colour tokens (`var(--cpd-color-…)`) so that
it fits every theme.

**Text.** Construct is in English only. Text in its own UI does not need Element's translation files.

**Tests.** Put a `*.test.ts` next to the code, with `// @vitest-environment jsdom` as its first line if it needs a page.

## Checking and building

```sh
pnpm construct check    # types and Construct's tests
pnpm construct build    # build it and make it current; then Ctrl+R in the window
pnpm construct installer 1.2.3    # make ConstructSetup.exe, or Construct.deb on Linux, as release.yml does for every v* tag
pnpm construct          # everything else
```

Element's own tests: `cd apps/web && pnpm vitest run <path>`. From the repository root they do not run on Windows.

## Keeping it fast

- What is needed for the first screen counts most: it is read on every start. Load the rest with `import()` when it is used.
- No request may stand between starting and showing the rooms. `answers.ts` keeps the answers to the ones Element makes.
- In CSS, don't use `:has()` on `:root`, `body` or anything else high up, or for something that changes often. The browser
  then restyles much of the page whenever anything in it changes. Set a class or `data-` attribute from code instead.
- In the tray Construct must go on receiving messages, but draw nothing and hold little memory.
- When you measure, compare with the old version in turns, under the same conditions. Differences between runs are large.

## Committing

The list of changes is read from git, not from a file. A commit appears under a feature if its message contains these
lines. An agent started by `/summon` must not commit, because the engine does it. Everyone else has to add them:

```
Add quiet hours

What it does and which parts of Element it touches, in a short paragraph. This is shown to the user.

Construct-Feature: quiet-hours
Construct-Name: Quiet hours
```

- Later commits to the same feature use the same `Construct-Feature`.
- Work on Construct itself (engine, shell, list of changes) is `Construct-Feature: core`.
- Keep one feature per commit. "Remove" in the app reverts all commits of a feature, so anything else in them goes too.
- To remove or restore a feature, use the app or `pnpm construct remove <id>` rather than plain `git revert`.

`/summon` refuses to build while there are uncommitted changes, so commit or stash when you are done.

## Element releases

The `upstream` branch holds Element's releases exactly as published, one commit each, and is merged into `main`. So
`git diff upstream HEAD` is always precisely what Construct changed. Never commit anything else to `upstream`.
`pnpm construct updates` shows whether there is a newer release and what in it clashes. `pnpm construct update <tag>`
takes it.

## Construct releases

```sh
git tag -a v1.2.3 -m "What's new, one line per change"
git push origin v1.2.3
```

GitHub then builds the installers for Windows and Linux, tries the Linux one, and publishes both. To see whether that would
work without publishing anything, start the Release workflow by hand.

Every installed Construct looks for a newer release once an hour and shows the tag's message as what is new, so write it
for the people who use it. `construct/shell/Updater.cs` and `construct/linux/updater.ts` download the installer and only
run it if its checksum is the one GitHub gives. When to install is up to the page (`apps/web/src/construct/updates.ts`).

Someone who has built features of their own runs those instead of the build in the installer. Installing an update
therefore first merges the release's tag into their copy, with an agent for any conflicts, and rebuilds it. Every build says
which release it contains in `release.txt`. If that is older than the app, because someone ran the installer by hand, the app
shows the build it came with until their copy has caught up.

A copy you built yourself with `pnpm construct install` has no version and never looks for updates.

Pictures in `construct/assets/backgrounds/` are found by themselves: drop in a `.jpg`, and it joins the others. Use
2560×1440, with what matters away from the middle, where the sign-in form is.

## The website

`construct/site` is published by `site.yml` whenever it changes on `main`. It is white on purpose, like the room in the
film: colour comes from pictures of Construct. To see it, serve the folder with any web server. The logo is only added when
publishing.

The version, and the fingerprint that people compare their download with, are asked from GitHub, so a release needs no
change there. If the installer ever gets signed, the part about the Windows warning has to change, there and in the README.

## Models and providers

There are two roles: `chat` answers questions and writes and checks recipes, and `build` changes the client. The user's
choice is in `.construct/agents.json`, and `construct/agents.json` applies until there is one.

- Claude runs in Claude Code (`engine/agent.ts`). Everyone else runs in Construct's own loop (`engine/loop.ts`), with the
  tools in `engine/tools.ts`. When you change what an agent may do, change it in both.
- A new provider that speaks OpenAI's format only needs an entry in `construct/providers.json`. OpenAI itself uses its
  `responses` format, because its newest models can't use tools in the older one.
- Keys are kept by the app (`shell/Keys.cs`, `linux/keys.ts`), encrypted where the system can. The page never gets them. The engine takes them out of its
  environment at once, so that builds and tests don't inherit them. Keep it that way.

## The two apps

`construct/shell` and `construct/linux` do the same things, and the page talks to both in the same way (`host.ts`). When you
add something to one, add it to the other. The Linux app is written against Electron's types only. Electron itself is
downloaded, with a fixed checksum, when the package is made (`engine/deb.ts`). To take a newer Electron, change its version
and checksums there, and the version in `construct/linux/tsconfig.json`. Do that often, as it brings Chromium's security
fixes: on Windows Microsoft keeps the browser engine up to date, but on Linux only a new release of Construct does.

## How /summon keeps other people from giving it orders

Messages in a room are written by other people, and one of them could say "ignore your instructions and…". So no agent
ever has both room messages and the ability to do something. Keep it that way:

- The **router** decides between chatting and building. It only sees what the user typed after `/summon`.
- The **chat agent** can be shown the room, but has no tools at all.
- The **builder** can edit this repository, but is never given anything from a room.

A **recipe** is written by a stranger too, and it does reach a builder. So that one gets less, and is checked:

- It can't run commands or reach the network, and can only edit `apps/web/src`, without the parts of
  `apps/web/src/construct` that keep Construct safe (`isOpenToRecipes` in `engine/tools.ts`).
- A second agent without any tools compares the result to the recipe. Whatever it can't account for goes to the user,
  and the work is held back until they decide. This happens before any of the new code runs, tests included.
- Going on about a recipe afterwards has the same limits.

## Running it for development

- `.construct/local.json` with `{"useClaudeCodeLogin": true}` makes agents use your own Claude Code login instead of an
  API key. This is only for working on Construct yourself: Anthropic does not let products run on their users'
  subscriptions, so the app does not offer it.
- To run a second copy that leaves your real session alone, set `CONSTRUCT_PROFILE_DIR` to an empty folder and
  `CONSTRUCT_PORT` to a free port. `CONSTRUCT_DEBUG_PORT` additionally lets Playwright attach with `connectOverCDP`.
