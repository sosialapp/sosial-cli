# Sosial CLI and MCP server

Post and schedule to Instagram, TikTok, Facebook, LinkedIn, X, YouTube, Threads, Pinterest, Telegram and Discord from your terminal or your AI app.

It uses the [Sosial API](https://api.sosial.app). You pay as you go from a prepaid wallet, with no monthly fee.

Want a calendar, an inbox and a link page instead? Use the [Sosial app](https://sosial.app).

## Start

You need Node.js 20 or newer and an API key from the [console](https://api.sosial.app/console).

```bash
npm install -g sosial
sosial login
```

Connect an account and post:

```bash
sosial profiles create "My brand"
sosial connect linkedin --profile PROFILE_ID
sosial accounts
sosial post "Hello from the terminal" --to linkedin --now
```

## Posting

Without `--now` or `--at`, a post is saved as a draft.

```bash
# Check the problems and the price. Nothing is saved.
sosial post "New shelves are in" --to instagram --media https://example.com/shelf.jpg --check

# Schedule it, with a file from your computer.
sosial post "New shelves are in" --to instagram,facebook --media ./shelf.jpg --at 2027-01-10T09:00 --tz Asia/Kuala_Lumpur

# See how it went.
sosial posts
```

`--to` takes account ids, usernames or networks. If a network has more than one account, use the id. TikTok also needs `--privacy everyone`, `friends` or `me`.

Add `--json` to any command to use it in a script. `sosial --help` lists every command, and `sosial api GET /analytics` calls any endpoint in the [API docs](https://api.sosial.app/docs).

## Use it in an AI app

There are two MCP servers. Pick the one for the account you have.

| You have | Server | Sign in |
| --- | --- | --- |
| An API account at [api.sosial.app](https://api.sosial.app) | This package: `npx -y sosial mcp` | API key |
| A team in the [Sosial app](https://sosial.app) | `https://sosial.app/api/mcp` | In the browser |

For this package, add it to the config of Claude Desktop, Cursor or another MCP app:

```json
{
  "mcpServers": {
    "sosial": {
      "command": "npx",
      "args": ["-y", "sosial", "mcp"],
      "env": { "SOSIAL_API_KEY": "sos_payg_..." }
    }
  }
}
```

It has 21 tools: read and connect accounts, check, create, schedule and delete posts, read and answer comments and messages, and read analytics.

## Good to know

- `--now`, `--at`, replies and messages reach real people and are charged to your wallet. The [prices](https://api.sosial.app/pricing) are public.
- `sosial login` saves the key in a file on your computer. `sosial logout` removes it. `SOSIAL_API_KEY` is used first when it is set.
- Give the key only the permissions it needs. You choose them in the console.
- The tool talks only to `api.sosial.app` and to the storage link it gets for an upload. It collects nothing.

## Links

- [Sosial](https://sosial.app): the social media manager
- [Sosial API](https://api.sosial.app): the API for developers
- [API docs](https://api.sosial.app/docs) and [changelog](https://api.sosial.app/changelog)
- [Self-hosted Sosial](https://github.com/sosialapp/Sosial.app)

Licensed under AGPL-3.0.
