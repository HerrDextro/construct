# Themes

The easy way to make a theme is in the app: type `/theme`, or go to Settings → Appearance → _Make or get themes_. This folder is for themes that come with Construct. Themes for others to download go in [the gallery](../gallery).

Each `.json` file here is a theme. Add one, run `pnpm construct build`, reload, and pick it in Settings → Appearance.

```json
{
    "name": "Deep Purple",
    "dark": true,
    "background": "#1b1622",
    "sidebar": "#141019",
    "text": "#f4effa",
    "accent": "#a97bff"
}
```

Those are enough: every other shade is mixed from them. All of these can be added:

| Setting          | What it does                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `author`         | Who made it                                                                                                                                                                                          |
| `link`, `danger` | Colours of links, and of errors and warnings                                                                                                                                                         |
| `mono`           | `true` to use shades of the accent for names, links and placeholder pictures too                                                                                                                     |
| `areas`          | Other `background`, `text` or `accent` colours for one part, such as `{ "header": { "text": "#ffb000" } }`. The parts are `spaces`, `rooms`, `header`, `timeline`, `composer`, `details` and `menus` |
| `wallpaper`      | A picture from [backgrounds](../assets/backgrounds) behind messages, such as `{ "image": "storm", "strength": 20 }`                                                                                  |

To set one shade exactly, add `overrides` with any of Element's [design tokens](https://compound.element.io/?path=/docs/tokens-semantic-colors--docs):

```json
"overrides": { "--cpd-color-text-link-external": "#7bd0ff" }
```

The theme used until you pick one is `default_theme` in [`construct/config.json`](../config.json).
