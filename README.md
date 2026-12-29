# Vyapar Master

A desktop ledger for a small trading business. It runs on macOS, Windows and Linux.

- Record sales and purchases with several products on one bill, and the money received and paid.
- Charge GST, print tax invoices, and see the GST on sales and purchases by rate.
- Design your bills, with your logo, UPI ID and bank details.
- Make monthly and yearly accounts for your accountant as a PDF or Excel file, and a GSTR-1 file for the GST portal.
- Keep parties and products, and see the statement of each party.
- See who has to pay you, whom you have to pay, and which bills are late, with charts by month, product and party.
- Back up the whole ledger with a password. Move records to and from Excel, and to Tally.
- Find short steps for each task in **Help**, and make the text larger in **Settings**.
- Send bills and payment reminders on WhatsApp (optional).
- Ask a built-in assistant about the ledger, and let it prepare bills, payments and reminders for you to save (optional).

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

The app then asks for your business details, your GST registration, and how customers pay you. Click **Set up later** to skip this. You can change everything in **Business details**.

### Updates

The app asks GitHub for a newer version when it starts, and then once a day. It sends nothing about you or your ledger. To stop it, open **Settings** and turn off **Check for new versions**.

- **Windows and Linux**: the new version downloads in the background. Click **Restart to update** when it suits you. The app never restarts by itself. The system may ask for your password.
- **macOS**: the app shows that a new version is there and opens the download page. Install it over the old one.

Your data stays. On Windows and Linux the app also saves a copy of the ledger first, in the data folder below, as `vyapar.sqlite3.before-update-<old version>.sqlite3`.

## Bills and GST

- **Numbers**: sales are numbered `26-27/1`, `26-27/2` and so on, and start again each April. To continue your own series, type the next number on your first sale. The number of a deleted bill is not used again.
- **Tax**: a sale in your own state has CGST and SGST (UTGST in a union territory). A sale to another state has IGST. The app takes the state from **Place of supply** on the bill, and from the party when that is empty.
- **Loading charge**: it is shared over the products by amount, and taxed at the rate of each product.
- **Not registered, or in the composition scheme**: sales have no GST. A registered seller gets a bill of supply instead of a tax invoice.
- **Old bills**: a bill keeps the names, addresses and GSTINs it was made with. To replace them, open the bill and click **Use current details**.

To change how bills look, open **Bill design**.

The app does not handle reverse charge, credit notes, exports, e-invoices or e-way bills. Show a sample bill to your accountant before you use it with customers.

## Accounts

Open **Accounts**, choose a month, a quarter or a financial year, and click **Save as PDF** or **Save as Excel**. Both files have:

- the sales and purchase registers, and the payments received and paid
- a ledger for each party, and what is owed on the last day, by age
- the GST by rate and by HSN code, if you have a GSTIN
- the totals of each month, and the bill numbers that are missing

They are made only from the bills and payments in the app. Expenses, stock, cash and loans are not in them, so they are not a balance sheet and show no profit.

**Save GST return file** makes the GSTR-1 file (JSON) for the GST portal, for one month or one quarter from May 2025. It needs a GSTIN in the regular scheme. The page first lists what the portal would refuse, such as a missing HSN code, and asks what the app cannot know. Credit notes, exports, reverse charge, advances and marketplace sales are not in the file. Litres are written as millilitres, because guides disagree on whether the portal accepts litres.

The file follows the [GSTR-1 format of GSTN](https://developer.gst.gov.in), "Save GSTR1 data" version 4.1. It has not been uploaded to the real portal yet. Let your accountant check it before you file.

## Your data

The ledger is one SQLite file, `vyapar.sqlite3`, on your computer:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/vyapar-master` |
| Windows | `%APPDATA%\vyapar-master` |
| Linux | `~/.config/vyapar-master` |

Open **Backup and files** to keep your data safe or use it in other apps. The app sends none of these files anywhere.

- **Protected backup** (`.vmbackup`): your whole ledger, encrypted with a password of at least 10 characters (scrypt and AES-256-GCM). Nobody can recover a forgotten password. Saved API keys and server addresses are left out.
- **Excel**: all records, and import of customers, suppliers, products and old bills with payments from a template. The file is checked first and saved all or nothing.
- **Tally**: an XML file of ledgers and Sales, Purchase, Receipt and Payment vouchers. In TallyPrime, press Alt+O and import it under Masters, then again under Transactions. Balances from before the first date are not in it. It was built from TallyPrime's published samples and has not been tried in TallyPrime.
- **Database file** (SQLite): for other programs. It has no password.

Before a file without a password goes into a folder that a cloud service copies, such as iCloud Drive or OneDrive, the app asks you. It cannot know every such service.

**Restore from backup** replaces the current ledger and restarts the app. The ledger you had is first saved in the folder above, as `vyapar.sqlite3.before-restore-<time>.sqlite3`.

A restore keeps the WhatsApp, AI and update settings of this computer and ignores those in the backup. On a new computer, enter them again.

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

Before you send to customers, try it once with a second phone of your own:

1. Add a party with the number of that phone, and a sale for it.
2. Send the bill with the PDF. Check that the PDF opens and the amounts are right.
3. Send the bill without the PDF. Check that the text arrives.
4. Send with the one-tap question. Check that the choices show and that you can tap one.
5. Send a payment reminder. Check the balance in it.

WAHA automates WhatsApp Web. It is not an official WhatsApp service. Sending in bulk can get your number restricted.

## AI assistant

The assistant is built in. Open **Assistant** and download its two models once (2.90 GB). After that it works without internet, and your questions and ledger data stay on your computer. You do not need an account, an API key or any other program. It uses up to 4 GB of memory while it answers, and frees most of it after 5 minutes without a question.

Ask in English or in Hindi written in English letters, for example "Who owes me the most?" or "Pichle mahine kitna becha?".

The model only works out what you are asking. The app then looks it up and writes the answer, so every name and amount comes from your ledger. The model can still misread a question, so each answer says what it is about, for example "Sales, 01 Dec 2026 to 29 Dec 2026".

It also prepares work for you:

| Type | What you get |
| --- | --- |
| "Sold 2 cement at 400 and 5 rods at 90 to Ram" | a bill, with GST and the total. A new party or product is added with it. |
| "Ram ne 5000 diye" | a payment, set against the oldest unpaid bills first |
| "Remind Ram" | the WhatsApp reminder, ready to send |
| "Bill 7 ka pdf" | the bill, with a button to save the PDF |
| "How do I take a backup?" | the steps, and a button that opens the page |

The assistant shows a card with what it understood. Nothing is saved or sent until you click. Check the name, the products and the total first, because the model can misread a sentence. It cannot change or delete a bill.

The model is [Qwen3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B) by Alibaba, in the [smaller version by Unsloth](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF). Its Apache 2.0 licence allows business use free of charge. It runs on [llama.cpp](https://github.com/ggml-org/llama.cpp), which is part of the installer.

### It learns from you

The assistant gets used to your way of working. Everything it learns is kept in your ledger file, on your computer.

- **Your requests**: when you save a card, it remembers what you wrote and what you saved. If an answer is wrong, click **Not right** and say it in other words.
- **Names**: when you pick a party or product for a word such as "sariya", that word means it next time. The card says so.
- **WhatsApp messages**: if you change a message before you send it, the next one of that kind has a **Use my last wording** button. It fills in the new name and amounts. Read the message before you send it.
- **Last rate**: a card says when this party last paid another rate for a product.

The second model, [EmbeddingGemma 2](https://huggingface.co/ggml-org/embeddinggemma-2-GGUF) (310 MB, Apache 2.0), finds earlier requests by meaning. The search runs inside the ledger with [SQLite-Vector](https://github.com/sqliteai/sqlite-vector) (Apache 2.0). Learning adds about a second to each question and 0.5 GB of memory. A card still needs your click, so check it as before.

Open **Settings** and look for **What the assistant has learnt** to see it, delete a line, forget everything, or turn learning off. Earlier requests are never sent to another AI server, and the files for Excel, Tally and other programs do not contain them.

### Use another server

In **Settings**, choose **Another server** to use any server that has an OpenAI-compatible API and supports structured output (`response_format` with a JSON schema). For example, with [Ollama](https://ollama.com):

1. Run `ollama pull qwen3.5:4b`.
2. Enter `http://localhost:11434/v1` as the address and `qwen3.5:4b` as the model, save, and click **Test connection**.

Your questions, with the names you type in them, then go to the server you enter. Your ledger does not.

## Develop

You need Node 26.

```sh
npm install
npm run engine   # assistant engine, once
npm run dev      # app with live reload
npm test
node scripts/assistant-eval/run.mjs <model.gguf> tuning   # check how well a model understands questions
npm start        # build the pages, then run the app
npm run package  # installer for your system, in dist/
```

Development runs use a separate `vyapar-master-dev` data folder, so they never open your real ledger.

To change the database, edit `models/schema.js`, run `npm run db:generate`, and commit the new files in `models/migrations`. The app applies them when it starts. CI fails if a migration is missing.

## Release

A release starts only when you start it. A merge to `main` publishes nothing.

1. In your branch, set the version:

   ```sh
   npm version minor --no-git-tag-version   # or patch, or major
   ```

2. Commit `package.json` and `package-lock.json`, and merge the pull request.
3. On GitHub, open Actions > Release > **Run workflow**, keep the branch on `main`, and run it.

The [Release workflow](.github/workflows/release.yml) then runs the tests and builds each installer. It installs each one on its own system, goes through the first setup and asks the assistant a question. If all of that passes, it creates the tag and publishes the release.

To save build minutes, a pull request runs only the tests, the page build and the dependency check. A change to `.md` files alone runs nothing. After a change to the WhatsApp messages, run Actions > CI > **Run workflow**. It checks them against a real WAHA server, without a linked phone, so nothing is delivered.

A release also has `latest.yml`, `latest-linux.yml` and a `.blockmap` file. Installed apps need them to update, so do not delete or rename any file of a release.

If a run fails for a temporary reason, use **Re-run failed jobs** in GitHub Actions. If the code needs a fix, merge the fix. The version is not used up, because nothing was published.

A version such as `1.2.0-beta.1` becomes a pre-release.

To test the installers without releasing, untick **Publish the release** before you run the Release workflow. The installers are kept with that run for 7 days.

### Signing

The installers are unsigned until you add these secrets in GitHub, under Settings > Secrets and variables > Actions. Pull requests never get them. Add all the secrets of a system together. The prices below can change, so check the linked pages.

**macOS**: join the [Apple Developer Program](https://developer.apple.com/programs/enroll/), 99 US dollars a year. In India you enrol in the Apple Developer app. Create a **Developer ID Application** certificate and export it with its private key as a `.p12` file.

| Secret | Value |
| --- | --- |
| `CSC_LINK` | the `.p12` file as text, from `base64 -i certificate.p12` |
| `CSC_KEY_PASSWORD` | the password of the `.p12` file |
| `APPLE_ID` | the email of your Apple account |
| `APPLE_APP_SPECIFIC_PASSWORD` | an app-specific password from [account.apple.com](https://account.apple.com) |
| `APPLE_TEAM_ID` | the Team ID from your membership page |

**Windows**: buy an [IV code signing certificate](https://www.ssl.com/products/software-integrity/code-signing/iv/) from SSL.com, 129 US dollars a year, with [eSigner](https://www.ssl.com/guide/esigner-pricing-for-code-signing/) cloud signing, from 20 US dollars a month for 20 signings. One release uses about 5. Microsoft's own [Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) is cheaper but not open to sellers in India.

| Secret | Value |
| --- | --- |
| `ES_USERNAME` | your SSL.com username |
| `ES_PASSWORD` | your SSL.com password |
| `ES_CREDENTIAL_ID` | the credential ID of the certificate |
| `ES_TOTP_SECRET` | the secret shown with the eSigner QR code |
| `ES_PUBLISHER_NAME` | the name on the certificate, exactly as written after `CN=` |

Windows can still warn about a signed app until enough people have installed it.
