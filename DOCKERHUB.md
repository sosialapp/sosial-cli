# Sosial MCP server and CLI

Post and schedule to Instagram, TikTok, Facebook, LinkedIn, X, YouTube, Threads, Pinterest, Telegram and Discord from your AI app or your terminal.

It uses the [Sosial API](https://api.sosial.app). You pay as you go from a prepaid wallet, with no monthly fee.

Want a calendar, an inbox and a link page instead? Use the [Sosial app](https://sosial.app).

## Use it in an AI app

You need an API key from the [console](https://api.sosial.app/console). Add this to the MCP config of Claude Desktop, Cursor or another MCP app:

```json
{
  "mcpServers": {
    "sosial": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "-e", "SOSIAL_API_KEY", "sosialapp/sosial"],
      "env": { "SOSIAL_API_KEY": "sos_payg_..." }
    }
  }
}
```

It has 21 tools: read and connect accounts, check, create, schedule and delete posts, read and answer comments and messages, and read analytics.

## Use it in the terminal

Add a command after the image name. Set `SOSIAL_API_KEY` in your shell first.

```bash
docker run --rm -e SOSIAL_API_KEY sosialapp/sosial accounts
docker run --rm -e SOSIAL_API_KEY sosialapp/sosial post "Hello from Docker" --to linkedin
docker run --rm sosialapp/sosial --help
```

A post is saved as a draft until you add `--now` or `--at`. To post a file from your computer, mount its folder: `-v "$PWD:/media"`, then `--media /media/photo.jpg`.

## Tags

- `latest`: the newest version
- `0.1.0`: this exact version

Both run on `linux/amd64` and `linux/arm64`.

## Good to know

- Publishing, scheduling, replies and messages reach real people and are charged to your wallet. See the [prices](https://api.sosial.app/pricing).
- Give the key only the permissions it needs. You choose them in the console.

## Links

- [Sosial](https://sosial.app): the social media manager
- [Sosial API](https://api.sosial.app): the API for developers
- [API docs](https://api.sosial.app/docs#cli) and [changelog](https://api.sosial.app/changelog)
- [Source code](https://github.com/sosialapp/sosial-cli), under AGPL-3.0
