# OIM for Penpot

Export Penpot designs as interactive, multilingual `.oim` images.

## Install

In Penpot, open **Plugins → Install with URL** (or press `Ctrl+Alt+P`) and enter:

```
https://plugins.oim.media/penpot/manifest.json
```

You need an OIM account at [oim.media](https://oim.media) to sign in and export.

## Features

- Export the selected board as an `.oim` image.
- Text layers become multilingual slots in 18 languages.
- Translate all texts in one step, using the AI quota of your OIM account. Mark a text **Don't translate** to keep it as is (brands, names, prices).
- Fonts are embedded in the file.

## Development

Requires Node.js and [pnpm](https://pnpm.io) (npm and yarn are not supported).

```bash
pnpm install
cp .env.example .env   # Supabase and OIM backend settings
pnpm dev               # dev server on http://localhost:5190
pnpm test
pnpm build
```

The variables in `.env.example` point the plugin to the OIM backend and sign-in service.

## Links

- [oim.media](https://oim.media)
- [oim-media/oim-open](https://github.com/oim-media/oim-open): the `.oim` format, player and spec

## License

Apache-2.0. See [LICENSE](LICENSE).
