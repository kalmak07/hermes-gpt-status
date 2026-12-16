# GPT Status for Hermes Desktop

[Русский](README.ru.md) · [MIT license](LICENSE)

See how much Codex quota you have left and how much context the current chat uses, without leaving the chat. GPT Status adds two readouts to the right of the Hermes Desktop status bar.

![Hermes Desktop status bar in Russian mode; account values are masked](docs/status-bar.png)

- **GPT 5h / 7d** shows the percentage **remaining** in the 5-hour and weekly Codex windows. Hover over it (or focus it with Tab) to see both reset countdowns. The popup follows the active Hermes theme.
- **Context** shows the focused chat's context occupancy in tokens, not the sum of tokens spent across the conversation. `≈` marks an estimate. Hover over the number for details. The last known reading is cached per chat and can appear before a fresh one arrives.

English is the default. Choose Russian or import your own translation in the plugin settings. The plugin is free and open source.

## Install

Requires **Hermes Desktop** with Hermes Agent **0.23.0 or later**. The quota indicator needs an `openai-codex` account connected in Hermes. No separate plugin login, API key, Python dependency, or build step is needed.

```sh
hermes plugins install kalmak07/hermes-gpt-status
```

In Desktop, enable **GPT Status** in the plugin settings if it isn't already active. If the bar doesn't update, use **Reload desktop plugins** from the command palette. If you installed an earlier standalone copy, back up `desktop-plugins/gpt-status/` outside the Desktop plugin directory first to avoid an ID collision.

To install manually, copy [`desktop/plugin.js`](desktop/plugin.js) to `desktop-plugins/gpt-status/plugin.js` under your Desktop Hermes home.

## Choose providers

Open **Settings → Plugins → GPT Status**. Codex is selected by default; you can also select Claude, DeepSeek, Qwen connections, OpenRouter, Nous, and other providers from the Hermes catalog. The bar shows remaining quota when Hermes returns numeric windows. It does not merge multiple accounts or turn model rate limits into monetary balances.

DeepSeek API balance uses the optional package backend and the active profile's existing `DEEPSEEK_API_KEY`; enable the package for that profile. A manual copy of `desktop/plugin.js` alone cannot provide this balance. The selected DeepSeek indicator makes a read-only request to `api.deepseek.com/user/balance` through the backend; the key never reaches the Desktop renderer. Other balances, including OpenAI API and Qwen billing, are not inferred from usage estimates.

## Translate the widget

In **Settings → Plugins → GPT Status → Language**, select **English**, **Русский**, or **Custom translation**. To use your own AI, copy the provided prompt, replace `YOUR_TARGET_LANGUAGE` with your language, and send it to the AI of your choice. Paste its JSON reply into **Translation JSON** and click **Apply translation**. You can also edit the JSON by hand. Missing strings use English. The plugin stores the translation locally and sends nothing to a translation service.

## When a number is missing

Hermes may need a little time to fetch the quota. If the provider doesn't report a window or Hermes can't identify one account unambiguously, the plugin shows `—` rather than guessing. A cold chat with no cached context reading may also show `—` until Hermes reports its context, often after its next response.

## Data and permissions

The plugin reads quota and context through the existing Hermes gateway (`model.options`, `session.context_breakdown`, and streamed usage). Hermes handles its normal provider quota checks. The plugin does not call OpenAI directly, read chat history or credential files, run shell commands, make model requests, send telemetry, or update itself. For the optional DeepSeek request it resolves the existing API key through Hermes's profile-scoped credential API. Desktop storage contains the provider selections and the latest numeric context reading and estimate flag for up to 200 chats, keyed by connection, profile, and chat ID. Countdown ticks run locally while the popup is open.

## Development

```sh
npm ci
npm test
hermes plugins validate . --install-deps
```

Node.js 22+ is needed only for tests. The code loaded by Desktop is the single file in `desktop/`; it runs against Hermes's own SDK and React. The status bar was tested on Windows. The plugin does not use OS-specific APIs.
