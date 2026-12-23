# Themes

Each `.json` file here is a theme. Add one, run `pnpm construct build`, reload, and pick it in Settings → Appearance. Or skip all that and type `/summon make me a deep purple theme`.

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

Those five settings are enough: every other shade is mixed from them. To pin one exactly, add `overrides` with any of Element's [design tokens](https://compound.element.io/?path=/docs/tokens-semantic-colors--docs):

```json
"overrides": { "--cpd-color-text-link-external": "#7bd0ff" }
```

The theme used until you pick one is `default_theme` in [`construct/config.json`](../config.json).
