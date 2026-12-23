# Recipes

A recipe describes a feature so well that anyone's agent can build it. These show up in everyone's Construct, behind the rabbit in the side panel under _Recipes_, or with `/recipes`. The app reads the newest list from this repository, so they need no new release.

Recipes are text and not code on purpose. You can judge half a page of English before you use it, and nobody runs code that a stranger wrote.

## Sending one in

Build something with `/summon`. Then click the rabbit, pick your feature, and press _Share as a recipe_. Your agent writes it, you correct it, and GitHub opens with the file filled in. Commit it there, and GitHub offers to send it in as a pull request.

A check looks at each recipe first. It refuses links and web addresses, HTML, characters you can't see, text over 4000 characters, and recipes that say nearly the same as another.

To run it yourself: `node construct/engine/recipe-list.ts`

## Before approving one

The check only finds what can be counted. Read the whole recipe, and turn it down if it:

- sends, collects or stores anything that its description doesn't promise
- mentions tokens, keys, passwords, sign-in or encryption
- speaks to the agent about rules, permissions or secrecy instead of describing a feature
- does something to other people that they wouldn't expect
- is too vague to tell what gets built
