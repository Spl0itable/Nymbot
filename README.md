<p align="center">
  <a href="https://nymbot.ai/app"><img src="images/readme/nymbot.webp" alt="Nymbot on a desktop and two phones: a web page previewed next to the chat, a code fix shown as a patch, and an encrypted conversation" width="100%"></a>
</p>

<h1 align="center">Nymbot</h1>

<p align="center">
  An AI assistant with no sign-up. Your messages are end-to-end encrypted on the way to it,<br>
  and you pay for each reply in Bitcoin.
</p>

<p align="center">
  <a href="https://nymbot.ai/app"><img src="https://img.shields.io/badge/Open_the_web_app-0b7a2f?style=for-the-badge&logo=pwa&logoColor=white" alt="Open the web app" height="28"></a>
  <a href="https://apps.apple.com/app/nymbot-private-ai-chat/id6811539453"><img src="https://img.shields.io/badge/App_Store-1c1c1e?style=for-the-badge&logo=apple&logoColor=white" alt="Download on the App Store" height="28"></a>
  <a href="https://play.google.com/store/apps/details?id=ai.nymbot"><img src="https://img.shields.io/badge/Google_Play-1c1c1e?style=for-the-badge&logo=googleplay&logoColor=white" alt="Get it on Google Play" height="28"></a>
  <a href="https://zapstore.dev/apps/ai.nymbot"><img src="https://img.shields.io/badge/Zapstore-1c1c1e?style=for-the-badge&logo=lightning&logoColor=white" alt="Get it on Zapstore" height="28"></a>
  <a href="https://download.nostrservices.com/apk/nymbot/app-release.apk"><img src="https://img.shields.io/badge/Android_APK-1c1c1e?style=for-the-badge&logo=android&logoColor=white" alt="Download the Android APK" height="28"></a>
</p>

<p align="center">
  <a href="https://github.com/Spl0itable/Nymbot/releases"><img src="https://img.shields.io/github/v/release/Spl0itable/Nymbot?label=release&color=0b7a2f" alt="Latest release"></a>
  <a href="https://github.com/Spl0itable/Nymbot/actions/workflows/build-provenance.yml"><img src="https://img.shields.io/github/actions/workflow/status/Spl0itable/Nymbot/build-provenance.yml?branch=main&label=reproducible%20build" alt="Build provenance status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Spl0itable/Nymbot?color=0b7a2f" alt="License: AGPL-3.0"></a>
  <a href="https://github.com/Spl0itable/Nymbot/commits/main"><img src="https://img.shields.io/github/last-commit/Spl0itable/Nymbot?color=0b7a2f" alt="Last commit"></a>
  <a href="#encryption"><img src="https://img.shields.io/badge/post--quantum-ML--KEM--768-7c5cff" alt="Post-quantum: ML-KEM-768"></a>
</p>

<p align="center">
  <a href="https://nymbot.ai">Website</a> ·
  <a href="https://nymbot.ai/docs/">Knowledge base</a> ·
  <a href="https://nymbot.ai/docs/api/">API</a> ·
  <a href="flutter/CHANGELOG.md">Changelog</a> ·
  <a href="#verify-build">Verify the build</a> ·
  <a href="#warrant-canary">Warrant canary</a>
</p>

---

Nymbot answers with Claude, GPT, Gemini, Grok, Kimi, Qwen, MiniMax or DeepSeek. You can pick the model or leave the choice to Nymbot. There is no email or password, because there is no account: your identity is a key made on your device, and your chats and credits belong to that key.

It also lives inside [Nymchat](https://nymchat.app), our messenger. Sign in to both with the same key and you have the same credits and the same Nymbot history in each.

There's a web app and native apps for Android and iOS. All of them are in this repository, along with the website, the bot and the API.

## Contents

- [What it does](#what-it-does)
- [What it costs](#what-it-costs)
- [How it works](#how-it-works)
- [Commands](#commands)
- [API](#api)
- [Run it yourself](#run-it-yourself)
- [Verify build](#verify-build)
- [Warrant canary](#warrant-canary)
- [Contributing](#contributing)
- [License](#license)

## What it does

### Chats

- Keep as many chats as you like, each with its own model, instructions and repositories. Pin them, tag them, file them in folders, and search all of them.
- Ask the next question before the last one is answered. Three requests can run at once, or up to ten if you raise the limit.
- Edit a question and the new answer goes on a branch, so the old one is still there.
- [Memory](https://nymbot.ai/docs/chats/) is a list of facts you can read, correct and delete. It's kept on your devices.
- Set a prompt to run once, hourly, daily or weekly.
- Save personas, skills and bots, or group chats in a [workspace](https://nymbot.ai/docs/workspaces/) with its own files and instructions.
- Share a read-only copy of a chat by link. The key is in the link itself, so we can't read the copy, and it's deleted after 24 hours.
- A ghost chat is never saved. Close the app and it's gone.

### Models

- On Standard, Nymbot [chooses a model](https://nymbot.ai/docs/models/) for each question. On Pro, you pin one, or write `@opus` at the start of a message to ask it once.
- Ask two models the same thing side by side.
- Turn up the effort and the model plans its answer first, or checks it afterwards.

### Code

- Connect a [repository](https://nymbot.ai/docs/git/) on GitHub, GitLab, Gitea or Forgejo. Nymbot reads the files it needs and answers from them.
- Turn writing on and it makes changes on a branch of its own and opens a pull request. It can show you a plan first, and it can watch the pull request for failed checks and review comments. Writing is off by default.
- Run Python and JavaScript [on your device](https://nymbot.ai/docs/sandbox/), free, or run other languages [on a server](https://nymbot.ai/docs/server-runs/) in a container that's destroyed afterwards.
- Pages, scripts and documents open [beside the chat](https://nymbot.ai/docs/artifacts/), with a preview and every earlier version.

### Research and files

- [Deep research](https://nymbot.ai/docs/research/) plans the questions, reads up to twenty pages, and writes a report with numbered sources.
- [Team mode](https://nymbot.ai/docs/team-mode/) splits a big research question or code change between two to four models, with yours in charge.
- Attach PDFs, Word files, CSV files and code. [Long documents](https://nymbot.ai/docs/documents/) are searched on your device, and only the passages that matter are sent. You can see which pages were used.
- Ask for a file and get one: PDF, Word, Excel, CSV and more.
- Add [connectors](https://nymbot.ai/docs/connectors/) for services that have an MCP server. Nymbot asks before each call unless you've allowed that tool.

### Pictures, video and speech

Make or edit a picture with `?image`, make a clip with `?video`, and have text read aloud with `?speak`. There are more than twenty [generators](https://nymbot.ai/docs/media/) to choose from. You can also talk to the composer, or have replies read out by your device.

### Your key and your devices

- Use a new key, an `nsec` you already have, a browser extension (NIP-07) or a remote signer (NIP-46).
- Keep an encrypted [backup](https://nymbot.ai/docs/identity/) of the key with Google, Apple or a passkey. If you lose the key and have no backup, nobody can give it back.
- Lock it on the device with a passphrase, passkey or fingerprint.
- Settings and chats sync between your devices, encrypted with your key.
- The app comes in more than 130 languages.

## What it costs

You get 10 replies a day free. After that you buy [credits](https://nymbot.ai/docs/credits/) over Lightning. There's no subscription.

| Balance | Price | Used for |
| --- | --- | --- |
| Standard | 10 sats a credit | Replies where Nymbot picks the model |
| Pro | 100 sats a credit | Replies from a model you pick, and research, repositories and server runs |

Replies are metered on what the model reads and writes, so a short one can cost a fraction of a credit. The app shows an estimate before you send and the real cost afterwards, and you can put a spending cap on a chat. A reply that fails isn't charged.

You can link your own Lightning wallet with Nostr Wallet Connect, or keep a small amount of ecash on your device. The mint you choose holds the bitcoin behind it, so treat it like cash. Credits aren't sold in the iPhone and iPad app, and it has no wallet.

## How it works

1. The app encrypts your message to Nymbot's key, wraps it in a second layer signed by a one-time key, and publishes it to [Nostr](https://github.com/nostr-protocol/nostr) relays.
2. The server fetches it, opens it and passes the text to the model.
3. The cost comes off the balance of the key that asked. The answer is encrypted back to that key the same way.

| Kind | What it is |
| --- | --- |
| `1059` | The gift wrap, which is all a relay sees ([NIP-59](https://github.com/nostr-protocol/nips/blob/master/59.md)) |
| `21059` | The short-lived kind of the same wrap. While two of your devices are open, one shows the other what it's working on. Relays pass it along and don't keep it |
| `13` | The seal inside it, signed by the sender |
| `14` | The message itself, unsigned ([NIP-17](https://github.com/nostr-protocol/nips/blob/master/17.md)) |
| `30078` | An announcement of a post-quantum key |
| `27235` | A short-lived signature that proves a request is yours |

The [protocol page](https://nymbot.ai/docs/protocol/) goes through it step by step.

### Encryption

Relays carry sealed messages from keys that are used once. They can tell that something is for Nymbot, and not who sent it or what it says. The live updates between your own devices use one key made for that and shared through your encrypted sync, so a relay can tell they belong together but not whose they are. Every message also has a second key exchange, [ML-KEM-768](https://csrc.nist.gov/pubs/fips/203/final), around the usual one, so someone recording traffic now for a future quantum computer would have to break both.

Nymbot itself has to read your question to answer it. So does the company that runs the model, when it isn't one we host. If you'd rather it didn't know who's asking, there's anonymous mode.

### Anonymous mode

`?anon` moves a chat to a throwaway key. Your credits move over as blind vouchers: the server signs them without being able to read them, so when one is spent it can't tell whose balance it came from.

This keeps your real key out of the chat. It doesn't hide your IP address from our server, or anything you write about yourself. Use Tor or a VPN if that matters to you. The [knowledge base](https://nymbot.ai/docs/anonymous/) lists what it can't hide, and [what the server sees](https://nymbot.ai/docs/encryption/) in either mode.

## Commands

Type `?` in a chat to get the list, or `?help`. The full reference is in the [knowledge base](https://nymbot.ai/docs/commands/).

<details>
<summary><b>Account, models and tools</b></summary>

<br>

| Command | What it does |
| --- | --- |
| `?balance`, `?buy` | See and buy credits |
| `?gift`, `?transfer` | Give some credits by link, or move your whole balance to another key |
| `?anon` | Chat from a throwaway key |
| `?model [name\|off]` | Pick a Pro model, or go back to Standard |
| `?effort [normal\|careful\|deep]` | How hard to think about each reply |
| `?compare` | Ask two models the same thing |
| `?git`, `?git writes on` | Connect a repository, and let Nymbot change it |
| `?repo [name]` | Turn a connected repository on or off for this chat |
| `!question` | Ask without sending the chat's history |
| `@model question` | Ask one model, once |

</details>

<details>
<summary><b>Questions, pictures and games</b></summary>

<br>

| Command | What it does |
| --- | --- |
| `?web query` | Search the web and answer from it |
| `?research question` | A long report with sources |
| `?summarize`, `?translate`, `?define` | Shorten, translate or look up a word |
| `?code task`, `?review` | Write code, or review the connected repositories |
| `?image description` | Make a picture, or change one you attach. `?image models` lists the generators |
| `?video description` | Make a short clip |
| `?speak text` | Make a voice clip, up to 800 characters |
| `?news`, `?btc`, `?time [place]` | Headlines, the Bitcoin price, the time |
| `?math`, `?units 10 km to mi` | Calculate and convert |
| `?trivia`, `?riddle`, `?wordplay`, `?joke` | Games |
| `?flip`, `?8ball question`, `?pick a b c` | Let chance decide |

</details>

<details>
<summary><b>This chat, and keeping things tidy</b></summary>

<br>

These run on your device and are free.

| Command | What it does |
| --- | --- |
| `?persona`, `?system`, `?bot`, `?workspace` | Set how this chat answers and what it knows |
| `?skills`, `?prompt`, `?save` | Use a saved skill or prompt, or save one |
| `?remember`, `?memory`, `?forget` | Add to memory, read it, or empty it |
| `?schedule` | Ask something on a schedule |
| `?ghost` | Don't save this chat |
| `?search`, `?rename`, `?pin`, `?archive`, `?tag`, `?folder` | Organize your chats |
| `?fork`, `?export [md\|json\|txt]`, `?stats` | Copy a chat, download it, or see what it has cost |
| `?clear` | Empty this chat |
| `?settings`, `?theme`, `?shortcuts`, `?guide` | Settings and help |

</details>

## API

The same models and the same balance are available from your own code. The [API](https://nymbot.ai/docs/api/) accepts OpenAI and Anthropic requests, so most tools only need a different address and a key, which you make in the app.

```sh
curl https://nymbot.ai/api/v1/chat/completions \
  -H "Authorization: Bearer $NYMBOT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "nymbot/auto", "messages": [{"role": "user", "content": "What is a Lightning invoice?"}]}'
```

There are setup notes for [Claude Code, Codex, Cline and others](https://nymbot.ai/docs/api-tools/). A key can have a spending cap and an expiry date. The free daily replies don't apply to the API.

## Run it yourself

You need Node 20 or newer.

```sh
git clone https://github.com/Spl0itable/Nymbot
cd Nymbot
npm ci
npm run build
python3 -m http.server 8080 -d dist
```

Then open http://localhost:8080/app/. Your copy still sends messages to the Nymbot service at `nymbot.ai`, because that is where the models and credits are. The bot and the API are in `functions/`, written for Cloudflare Pages. To use a backend of your own, change `apiHost` in [`app/js/config.js`](app/js/config.js).

| Path | What it is |
| --- | --- |
| [`app/`](app/) | The web app |
| [`flutter/`](flutter/) | The Android and iOS app |
| [`functions/`](functions/) | The bot, the credits and the API |
| [`pages/`](pages/), `index.html` | The website and knowledge base |
| [`i18n/`](i18n/) | Translations |

## Verify build

The web app has no build step of its own: the files in [`app/`](app/) are the files your browser runs. So you can check that the site is running the code in this repository.

Open **About** in the app. It downloads each file again, hashes it in your browser, works out a single `bundleHash` from the result, and looks that hash up in the attestations that [GitHub Actions](../../actions/workflows/build-provenance.yml) signs for every commit here. Since the hash comes from the files and not from anything the site claims, a modified site can't vouch for itself.

| About says | Meaning |
| --- | --- |
| Verified | Every file matches a signed build, on `nymbot.ai` |
| Verified build, not the official app | The same code, hosted by someone else |
| Mismatch | Some files were changed, or a script was added to the page |
| Unofficial build | No signed build matches |
| Provenance unreachable | GitHub couldn't be reached to check |

To check it without trusting the app:

```sh
git clone https://github.com/Spl0itable/Nymbot
cd Nymbot
git checkout <commit shown in the About sheet>
npm ci
npm run build
cat dist/app/bundle-hash.txt
```

The hash should match the one in the About sheet and in that commit's Build provenance run. You can check the signature too:

```sh
gh attestation verify dist/app/build-manifest.json --repo Spl0itable/Nymbot
```

<details>
<summary><b>Android and iOS</b></summary>

<br>

**Android.** The app hashes its own APK and compares it with the hash published for that release on [Zapstore](https://zapstore.dev/apps/ai.nymbot). That listing is a signed Nostr event (`kind 3063`), and the app only accepts it from our publisher key.

**Google Play.** This can't be checked. Google signs the app again and splits it for each device, so there is no published hash to compare. The app tells you so. Install the APK if you want to verify it.

**iOS.** This can't be checked either. Apple encrypts and signs every download separately. If you want verified code on an iPhone, use the web app.

</details>

## Warrant canary

[`canary.json`](canary.json) is a signed statement that we have not received a secret government order for Nymbot user data. A gag order can stop us from talking about one, but it can't make us keep publishing a statement that isn't true. If the canary goes stale or disappears, take that as the message.

It has a date by which it must be renewed, and the latest Bitcoin block hash from when it was signed, which proves it wasn't signed long in advance. The About sheet fetches it straight from this repository and shows green when it's current, amber when it's unsigned or overdue, and red when the signature is wrong or the file is gone.

<details>
<summary><b>Checking it by hand</b></summary>

<br>

It's a Nostr event of `kind 30078` with the `d` tag `nymbot-warrant-canary`, signed by `d49a9023a21dba1b3c8306ca369bf3243d8b44b8f0b6d1196607f7b0990fa8df`. The same key signs Nymchat's canary under a different `d` tag, so one can't stand in for the other.

</details>

## Contributing

Pull requests are welcome. For anything big, open an issue first so we can talk it through. If you've found a security problem, please email [support@nymbot.ai](mailto:support@nymbot.ai) and don't open a public issue.

If you fork Nymbot, read [AGENTS.md](AGENTS.md). It covers the credit and source link that have to stay.

## Contact

Nymbot is made and run by [21 Million LLC](https://nostrservices.com). The lead developer is [@Luxas#a8df](https://njump.me/npub16jdfqgazrkapk0yrqm9rdxlnys7ck39c7zmdzxtxqlmmpxg04r0sd733sv). For help, write to [support@nymbot.ai](mailto:support@nymbot.ai).

Using Nymbot on nymbot.ai means agreeing to the [Terms of Service](https://nymbot.ai/terms/) and [Privacy Policy](https://nymbot.ai/privacy/).

## License

Copyright © 21 Million LLC

Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0). See the [LICENSE](LICENSE) file for the full text, or https://www.gnu.org/licenses/agpl-3.0.html.

[NOTICE](NOTICE) adds two additional terms under AGPL-3.0 section 7: any copy or modified version not distributed by 21 Million LLC must show the attribution "Based on Nymbot by 21 Million LLC" with a link to the original source, https://github.com/Spl0itable/Nymbot, in its NOTICE file and on its About screen, and modified versions must mark themselves as modified. The original app shows the credit "© 21 Million LLC" instead. [AGENTS.md](AGENTS.md) explains what that means for a fork.
