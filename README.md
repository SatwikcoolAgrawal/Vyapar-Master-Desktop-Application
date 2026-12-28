# Vyapar Master

A desktop ledger for a small trading business. It runs on macOS, Windows and Linux.

- Record sales and purchases, and the payments against them.
- Keep parties and products, and see the statement of each party.
- See what is receivable, payable and overdue, with charts by month, product and party.
- Export entries to CSV. Back up and restore the whole ledger.
- Send bills and payment reminders on WhatsApp (optional).
- Ask questions about the ledger and draft entries with an AI model (optional).

## Install

Download the file for your computer from [Releases](https://github.com/SatwikcoolAgrawal/Vyapar-Master-Desktop-Application/releases).

| Computer | File |
| --- | --- |
| Mac with Apple silicon (M1 or later) | `vyapar-master-<version>-mac-apple-silicon.dmg` |
| Mac with Intel | `vyapar-master-<version>-mac-intel.dmg` |
| Windows, 64-bit | `vyapar-master-<version>-win-x64.exe` |
| Debian or Ubuntu, 64-bit | `vyapar-master-<version>-linux-amd64.deb` |

To see which Mac you have, open Apple menu > About This Mac. If macOS says the app needs Rosetta or an update, you have the Intel file on an Apple silicon Mac.

### Check the download

The installers are not signed with an Apple or Microsoft certificate, so check the file first. Compare its SHA-256 with the line in `SHA256SUMS.txt` on the same release page.

```sh
shasum -a 256 vyapar-master-*.dmg                  # macOS
Get-FileHash vyapar-master-*.exe                   # Windows PowerShell
sha256sum --check --ignore-missing SHA256SUMS.txt  # Linux
```

### Open it the first time

- **macOS**: drag the app to Applications and open it. macOS blocks it. Open System Settings > Privacy & Security, scroll down and click **Open Anyway**.
- **Windows**: if SmartScreen shows a warning, click **More info**, then **Run anyway**.
- **Linux**: run `sudo apt install ./vyapar-master-<version>-linux-amd64.deb`.

The app does not update itself. To update, install the newer version over the old one. Your data stays.

## Your data

The ledger is one SQLite file, `vyapar.sqlite3`, on your computer:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/vyapar-master` |
| Windows | `%APPDATA%\vyapar-master` |
| Linux | `~/.config/vyapar-master` |

To back up, open **Settings** and click **Back up ledger**. Keep the file on another disk. It holds customer names and phone numbers and is not encrypted.

**Restore from backup** replaces the current ledger and restarts the app. The ledger you had is first saved in the folder above, as `vyapar.sqlite3.before-restore-<time>.sqlite3`.

A restore keeps the WhatsApp and AI settings of this computer and ignores those in the backup. On a new computer, enter them again.

## WhatsApp

Messages go through [WAHA](https://waha.devlike.pro), a WhatsApp gateway that you run yourself. It needs Docker and WAHA 2026.6.1 or later, because older free versions cannot send files. On an Apple silicon Mac, use the image `devlikeapro/waha:arm` in the command below.

1. Start WAHA with a long key of your own:

   ```sh
   docker run -it --rm -p 127.0.0.1:3000:3000 -v waha-sessions:/app/.sessions -e WAHA_API_KEY=<your key> --name waha devlikeapro/waha
   ```

   The volume keeps WhatsApp linked after a restart.
2. Open http://localhost:3000/dashboard. Sign in with the username and password that WAHA prints in its startup log.
3. Start the `default` session and scan the QR code from WhatsApp > Linked devices on your phone.
4. In the app, open **Settings**, enter `http://localhost:3000` and the key, save, and click **Test connection**.

WAHA automates WhatsApp Web. It is not an official WhatsApp service. Sending in bulk can get your number restricted.

## AI assistant

The assistant is built in. Open **Assistant** and download its model once (1.26 GB). After that it works without internet, and your questions and ledger data stay on your computer. You do not need an account, an API key or any other program. It uses 1.5 to 3 GB of memory while it answers, and frees most of it after 5 minutes without a question.

The assistant is a small model and can misread a question or mix up who owes whom. So the app also shows the figures it looked up under each reply, as “From your ledger”, straight from your entries. If a reply has an amount that did not come from your ledger, the app says so below it.

The model is [LFM3 1.7B](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF) by Liquid AI. Its licence allows business use free of charge up to a yearly revenue of 10 million US dollars. It runs on [llama.cpp](https://github.com/ggml-org/llama.cpp), which is part of the installer.

### Use another server

In **Settings**, choose **Another server** to use any server that has an OpenAI-compatible API and a model that can use tools. For example, with [Ollama](https://ollama.com):

1. Run `ollama pull qwen3:4b`.
2. In the Ollama app's settings, raise the context length to 16k or more. Long lists can be cut off at the default. A longer context uses more memory.
3. Enter `http://localhost:11434/v1` as the address and `qwen3:4b` as the model, save, and click **Test connection**.

Your questions, and the ledger data needed to answer them, then go to the server you enter. With another company's server they go to that company.

The assistant cannot save, change or delete anything. It drafts an entry and you save it.

## Develop

You need Node 24.

```sh
npm install
npm run engine   # assistant engine, once
npm run dev      # app with live reload
npm test
npm start        # build the pages, then run the app
npm run package  # installer for your system, in dist/
```

Development runs use a separate `vyapar-master-dev` data folder, so they never open your real ledger.

To change the database, edit `models/schema.js`, run `npm run db:generate`, and commit the new files in `models/migrations`. The app applies them when it starts. CI fails if a migration is missing.

## Release

A merge to `main` publishes a release when the version in `package.json` is new. Other merges only run the tests.

1. In your branch, set the version:

   ```sh
   npm version minor --no-git-tag-version   # or patch, or major
   ```

2. Commit `package.json` and `package-lock.json`, and merge the pull request.

The [Release workflow](.github/workflows/release.yml) then runs the tests, builds each installer and starts each built app. If all of that passes, it creates the tag and publishes the release with the installers and `SHA256SUMS.txt`.

If a run fails for a temporary reason, use **Re-run failed jobs** in GitHub Actions. If the code needs a fix, merge the fix. The version is not used up, because nothing was published.

A version such as `1.2.0-beta.1` becomes a pre-release.

To test the builds without releasing, open Actions > Release > **Run workflow**. The installers are kept with that run for 7 days.
