# How to use Construct

Construct is Element, a Matrix chat client, plus agents that answer questions and can change the client itself. Everything Construct adds is behind **the rabbit**: the button at the bottom of the panel on the far left. It opens a window with four tabs: Changes, Recipes, Models and Updates.

## Commands

Typed in the message box of any room. Nobody else sees them.

- `/summon <anything>`: ask an agent something, or ask for a change to the client
- `/models`: choose which AI models agents use
- `/recipes`: get features that other people thought of
- `/construct`: see and undo what has been changed in this client
- `/updates`: see whether there is a newer Construct
- `/theme`: make or get themes

## Opening it faster

Closing the window leaves Construct running in the tray by the clock, so that messages keep arriving, and opening it from there is instant. To have that right after starting the PC: **Settings → Preferences → Open Construct when you log in to your computer → Minimised**. It is off until the user turns it on, as it uses some memory all the time: roughly 100 MB on Windows, more on Linux.

Without internet, Construct opens too, with the rooms and messages it has saved.

## Agents

`/summon` starts an agent. It reports in a panel in the bottom right corner that only the user sees. Click **Agents** there to open or fold it.

- A question gets an answer. If it was about the conversation, **Post to** the room and **Copy** are below it. Nothing is posted by itself.
- A request for a change gets built, which takes some minutes. Then press **Reload to use it**. To adjust the result, type under it in the panel.
- **Stop** ends an agent that is working.

An agent only reads the room when the question needs it, and then gets the last 200 messages at most. An agent that builds never sees any messages.

The first time, agents need two things: a model (see below), and a one-time setup of about 4 GB with the source code and tools. Construct offers that setup when it is needed.

## Choosing the model, provider and effort

Rabbit → **Models**, or `/models`. There are two choices:

- **Answering**: for questions, and for writing and checking recipes
- **Building**: for changing the client. Works best with the strongest model

For each, pick a **Provider** and then a **Model**. **Effort** (Quick, Balanced or Thorough) shows for Claude and GPT only; other providers decide that themselves. A choice is saved at once and used from the next agent on.

The providers are Anthropic (Claude), OpenAI (GPT), Google (Gemini), OpenRouter, Ollama (on this PC), and Another service, which is any that speaks OpenAI's format, such as Groq, Mistral or LM Studio. All except Ollama need an API key, which is paid by use and is not the same as a subscription to ChatGPT or Claude.

To add, change or remove a key: the list under **Providers** on the same tab, with **Set up**, **Change** and **Forget**. The key is typed in a separate window. Never ask the user to type a key in the chat.

## Changes: switching features on and off, or removing them

Rabbit → **Changes**, or `/construct`. Lists everything that was changed over Element, newest first. Pick one to:

- switch it on or off, which works at once
- **Remove the code**, which rebuilds the client, and **Put it back** later
- **Share as a recipe**, for features the user made
- see which files it changed

At the bottom of the list is Element itself, with **Check for a newer Element**.

If a new build doesn't start, Construct goes back to the last one by itself. The user can also do that: right-click Construct's icon by the clock → **Go back to the previous build**.

## Recipes

Rabbit → **Recipes**, or `/recipes`. Descriptions of features that other people came up with. The user reads one, and their own agent builds it. If a second agent finds something in the result that the recipe didn't mention, it asks before anything is used.

## Updates

Rabbit → **Updates**, or `/updates`. Shows the version, **Check for updates**, and what is new. **Install updates by themselves** is off until the user turns it on. Construct looks for a new version every hour.

On Linux, installing an update asks for the user's password, so there it can't happen by itself.

## The window

Closing the window keeps Construct running by the clock, so that messages keep arriving. To quit, right-click the icon there → **Quit**. On a Linux desktop that has no such icons, closing the window quits.

Ctrl+R reloads the client.

## Element's own settings

The gear at the bottom of the panel on the far left → **All settings**. The tabs are:

- **Account**: name, picture, status, password, and deactivating the account
- **Devices**: where the user is signed in, verifying and signing out other devices
- **Appearance**: theme, message layout, font size
- **Notifications**: what notifies, sounds, keywords
- **Preferences**: language, time, showing when the user is online, writing messages, link previews, hiding pictures and invites
- **Keyboard**: all shortcuts
- **Sidebar**: which spaces show
- **Voice & Video**: microphone, camera and speakers
- **Security & Privacy**: ignored users, and accepting or rejecting all invites at once
- **Encryption**: recovery key, key storage and backup
- **Help & About**: versions, and clearing the cache

Notifications for one room: right-click the room in the list → **Notifications**, or in the room's own settings.

While Construct's window is in front, there are no notifications or sounds for messages, whichever room is open. They come when it is behind another window, minimised or in the tray. Calls still ring inside the window.

Searching in encrypted rooms isn't available in Construct.
