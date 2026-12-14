# GPT Status for Hermes Desktop

[Русский](README.ru.md) · [MIT license](LICENSE)

See how much Codex quota you have left and how much context the current chat uses, without leaving the chat. GPT Status adds two readouts to the right of the Hermes Desktop status bar.

![Hermes Desktop status bar showing GPT quota and chat context; account values are masked](docs/status-bar.png)

- **GPT 5ч / 7д** shows the percentage **remaining** in the 5-hour and weekly Codex windows. Hover over it (or focus it with Tab) to see both reset countdowns. The popup follows the active Hermes theme.
- **Контекст** shows the focused chat's context occupancy in tokens, not the sum of tokens spent across the conversation. `≈` marks an estimate. Hover over the number for details. The last known reading is cached per chat and can appear before a fresh one arrives.

The widget currently uses Russian labels. The plugin is free and open source.

## Install

Requires **Hermes Desktop** with Hermes Agent **0.23.0 or later**. The quota indicator needs an `openai-codex` account connected in Hermes. No separate plugin login, API key, Python dependency, or build step is needed.

```sh
hermes plugins install kalmak07/hermes-gpt-status
```

In Desktop, enable **GPT Status** in the plugin settings if it isn't already active. If the bar doesn't update, use **Reload desktop plugins** from the command palette. If you installed an earlier standalone copy, back up `desktop-plugins/gpt-status/` outside the Desktop plugin directory first to avoid an ID collision.

To install manually, copy [`desktop/plugin.js`](desktop/plugin.js) to `desktop-plugins/gpt-status/plugin.js` under your Desktop Hermes home.

## When a number is missing

Hermes may need a little time to fetch the quota. If the provider doesn't report a window or Hermes can't identify one account unambiguously, the plugin shows `—` rather than guessing. A cold chat with no cached context reading may also show `—` until Hermes reports its context, often after its next response.

## Data and permissions

The plugin reads quota and context through the existing Hermes gateway (`model.options`, `session.context_breakdown`, and streamed usage). Hermes handles its normal provider quota checks. The plugin does not call OpenAI directly, read credentials or chat history, run shell commands, make model requests, send telemetry, or update itself. It stores only the latest numeric context reading and estimate flag for up to 200 chats, keyed by connection, profile, and chat ID in the plugin's local Desktop storage. Countdown ticks run locally while the popup is open.

## Development

```sh
npm ci
npm test
hermes plugins validate . --install-deps
```

Node.js 22+ is needed only for tests. The code loaded by Desktop is the single file in `desktop/`; it runs against Hermes's own SDK and React. The status bar was tested on Windows. The plugin does not use OS-specific APIs.
