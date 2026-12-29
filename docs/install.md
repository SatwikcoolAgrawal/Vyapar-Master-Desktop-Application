# Install and update

[README](../README.md)

Download the file for your computer from [Releases](https://github.com/SatwikcoolAgrawal/VanikKosh/releases).

| Computer | File |
| --- | --- |
| Mac with Apple silicon (M1 or later) | `vanikkosh-<version>-mac-apple-silicon.dmg` |
| Mac with Intel | `vanikkosh-<version>-mac-intel.dmg` |
| Windows, 64-bit | `vanikkosh-<version>-win-x64.exe` |
| Debian or Ubuntu, 64-bit | `vanikkosh-<version>-linux-amd64.deb` |

To see which Mac you have, open Apple menu > About This Mac. If macOS says the app needs Rosetta or an update, you have the Intel file on an Apple silicon Mac.

## Check the download

The installers are not signed with an Apple or Microsoft certificate, so check the file first. Compare its SHA-256 with the line in `SHA256SUMS.txt` on the same release page.

```sh
shasum -a 256 vanikkosh-*.dmg                  # macOS
Get-FileHash vanikkosh-*.exe                   # Windows PowerShell
sha256sum --check --ignore-missing SHA256SUMS.txt  # Linux
```

## Open it the first time

- **macOS**: drag the app to Applications and open it. macOS blocks it. Open System Settings > Privacy & Security, scroll down and click **Open Anyway**.
- **Windows**: if SmartScreen shows a warning, click **More info**, then **Run anyway**.
- **Linux**: run `sudo apt install ./vanikkosh-<version>-linux-amd64.deb`.

The app then asks for your business details, your GST registration, and how customers pay you. Click **Set up later** to skip this. You can change everything in **Business details**.

## Updates

The app asks GitHub for a newer version when it starts, and then once a day. It sends nothing about you or your ledger. To stop it, open **Settings** and turn off **Check for new versions**.

- **Windows and Linux**: the new version downloads in the background. Click **Restart to update** when it suits you. The app never restarts by itself. The system may ask for your password.
- **macOS**: the app shows that a new version is there and opens the download page. Install it over the old one.

From version 1.3.0 the app is called VanikKosh instead of Vyapar Master. Close the old app before you open the new one, which then takes over your ledger. On a Mac, delete the old `vyapar-master` from Applications, because it would start with an empty ledger. You may have to link WhatsApp and enter saved API keys again.

Your data stays. On Windows and Linux the app also saves a copy of the ledger first, in the [data folder](data.md), as `vanikkosh.sqlite3.before-update-<old version>.sqlite3`.
