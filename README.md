# Vyapar Master

Desktop ledger for a small trading business. Bills, GST, payments and accounts on macOS, Windows and Linux.

> [!NOTE]
>
> Your ledger stays on your computer. It needs no account and works without internet.

## Overview

✅ Make GST bills with your own logo, UPI ID and design

✅ See who has to pay you, whom you have to pay, and what is late

✅ Save monthly and yearly accounts as PDF or Excel, and a GSTR-1 file

✅ Back up with a password, and move records to and from Excel, and to Tally

✅ Ask a built-in assistant in English or Hindi, and let it prepare bills and payments

✅ Send bills and payment reminders on WhatsApp

![The home page of Vyapar Master](docs/home.png)

## Getting Started

1. Download the file for your computer from [Releases](https://github.com/SatwikcoolAgrawal/Vyapar-Master-Desktop-Application/releases).
2. Install it. The installers are not signed yet, so [check the file and allow it](docs/install.md) the first time.
3. Enter your business details, and make your first bill with **New sale**.

To send on WhatsApp, scan a code once with your phone. The assistant is optional, and you can add it later.

## Guides

- [Install and update](docs/install.md)
- [Bills and accounts](docs/bills-and-accounts.md)
- [Your data, backup, Excel and Tally](docs/data.md)
- [Assistant](docs/assistant.md)
- [WhatsApp](docs/whatsapp.md)
- [Develop and release](docs/development.md)

## Development

You need Node 26.

```bash
npm install
npm run engine   # assistant engine, once
npm run dev      # app with live reload
npm run check    # all tests and checks
```

## License

[All rights reserved](LICENSE).
