---
name: Clean links
description: Removes tracking codes from links when you paste them, so nobody can follow where a link came from.
author: HerrDextro
---

When I paste text into the message box, remove the parts of web links that are only there for tracking, before the text appears.

What to remove from the question-mark part of a link:

- every parameter that starts with utm_
- fbclid, gclid, dclid, msclkid, igshid, igsh, mc_cid, mc_eid, yclid, twclid, ttclid and _hsenc, _hsmi
- si, but only on links to YouTube and Spotify

How it should behave:

- Everything else in the link stays exactly as it was, including the order of the other parameters and the part after a hash sign. If nothing is left after the question mark, the question mark goes too.
- Only change pasted text. Leave what I type, what others send, and pasted pictures and files alone.
- If no link in the pasted text has any of these, do nothing at all, so that pasting works exactly as it normally does.
- When something was removed, the text is inserted at the cursor and replaces what was selected, like a normal paste. Undo with Ctrl+Z works.
- It works in the message box of rooms and threads, and when editing a message.
- Don't look anything up and don't open the links. This only looks at the text.
- It is on by default. There is nothing to adjust.
