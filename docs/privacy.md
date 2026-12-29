# Privacy

[README](../README.md)

The app has no online account and no server of its own. The developer never receives your ledger, your customers' details or how you use the app.

## What the app keeps

The app saves what you type: your business details, GST and bank or UPI details, customers, suppliers, bills and payments. It is all on your computer, in the [data folder](data.md). The ledger file is not encrypted, so protect your computer with a password. A protected backup is encrypted.

## What leaves your computer

| When | What | Who gets it |
| --- | --- | --- |
| You send on WhatsApp | the message, the bill and the customer's number | WhatsApp |
| You set up a WhatsApp gateway | the same | the gateway you chose |
| You choose another server for the assistant | your questions, and the ledger details needed to answer them | the server you chose |
| You download the assistant | a download request, nothing from your ledger | Hugging Face |
| The app looks for a new version | a request, nothing from your ledger | GitHub |
| You click **Report a problem** | only what you write on the page that opens | GitHub, where anyone can read it |

Without another server, the assistant works on your computer and sends nothing. A copy from the Microsoft Store does not ask GitHub for new versions, because the Store updates it.

## Your choices

- Turn off **Check for new versions** in Settings.
- Click **Unlink WhatsApp** in Settings to remove the chats from this computer.
- Remove a customer, a bill or what the assistant has learnt in the app at any time.
- To remove everything, uninstall the app and delete the [data folder](data.md). Uninstalling alone keeps your ledger.

## Questions

Ask on the [issues page](https://github.com/SatwikcoolAgrawal/VanikKosh/issues). It is public, so leave out customer names and amounts.
