# Publish in the Microsoft Store

[README](../README.md) · [Develop and release](development.md)

The Store signs the app for free, so Windows shows no warning when someone installs it from there. The installer on GitHub still shows one.

## Once

1. Choose the account type. You cannot change an individual account to a company account later.
   - **Company**: for a registered business. You verify it with a D-U-N-S number or business documents.
   - **Individual**: for one person. Microsoft does not allow it for an app that [needs financial information](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) such as bank details or tax numbers. This app only offers those fields, and Microsoft decides whether that is allowed.
2. Register at [storedeveloper.microsoft.com](https://storedeveloper.microsoft.com). Both types are free.
3. In Partner Center, create an app of the type **MSIX or PWA** and reserve the name **VanikKosh**. Search for it on [ipindia.gov.in](https://ipindia.gov.in) first.
4. Open **Product management > Product identity**. Copy the three values into `build.appx` in `package.json`, exactly as shown:

   | Partner Center | `package.json` |
   | --- | --- |
   | Package/Identity/Name | `identityName` |
   | Package/Identity/Publisher | `publisher` |
   | Package/Properties/PublisherDisplayName | `publisherDisplayName` |

   `displayName` must be the name you reserved.

## Each version

1. Run the Release workflow. The package is in the run's **microsoft-store** file, a `.zip` with the `.appx` inside. It does not go on the GitHub release, because it only installs through the Store.
2. In Partner Center, start a submission and upload the `.appx`.
3. The first time, set the audience to **Private** and install the app from the Store on a Windows computer. Try a bill, a backup, the assistant and WhatsApp.
4. Make it public.

## What to fill in

- **Privacy policy**: the address of [privacy.md](privacy.md) on GitHub.
- **Generative AI**: yes. Say so in the description too. Users report a bad answer with **Report a problem** in Help.
- **Start of the description**: WhatsApp sending needs a phone with WhatsApp, and the app is not made by WhatsApp.
- **runFullTrust**, if asked: the app is a desktop app built with Electron.
- **Notes for certification**: no sign-in is needed. Click **Set up later** on the first page.

## Differences from the GitHub version

- The Store installs updates. The app does not look for them.
- The ledger is in `%USERPROFILE%\vanikkosh`. Windows deletes the usual folder of a Store app when the app is uninstalled.
- It starts with an empty ledger. To move from the GitHub version, make a protected backup there and restore it here.
