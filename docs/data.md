# Your data

[README](../README.md)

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
