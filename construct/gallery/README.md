# Theme gallery

These themes show up in everyone's Construct, under Settings → Appearance → _Make or get themes_. They work without a new release: the app reads the newest list from this repository.

## Sending in a theme

Make one in the app and press _Share_. That opens GitHub with the file filled in. Commit it there, and GitHub offers to send it in as a pull request.

A check then looks at each theme. It refuses:

- a theme that looks the same as one that is already here, or that comes with Construct
- a name that is taken
- text that is hard to read on its background
- anything other than colours and the settings described in [construct/themes](../themes/README.md)

To run the check yourself: `node construct/engine/gallery.ts`
