# WhatsApp

[README](../README.md)

The app sends bills and reminders through your own WhatsApp. There is nothing to set up.

1. Open the bill and click **Send on WhatsApp**.
2. Read the message and click **Open WhatsApp**. WhatsApp opens at the customer's chat with the message filled in.
3. Press Send in WhatsApp.
4. Paste the PDF in the same chat and press Send again. The app has already copied it. On Linux, click **Show PDF** and drag the file into the chat.

If WhatsApp is not installed on the computer, your browser opens. Choose WhatsApp Web there. The first time, scan its code with WhatsApp on your phone, under Linked devices.

## Send without opening WhatsApp

Most shops do not need this. It sends the message, the PDF and a one-tap question with one click, but a computer person has to run a gateway.

Messages go through [WAHA](https://waha.devlike.pro), a WhatsApp gateway that you run yourself. It needs Docker and WAHA 2026.6.1 or later, because older free versions cannot send files. On an Apple silicon Mac, use the image `devlikeapro/waha:arm` in the command below.

1. Start WAHA with a long key of your own:

   ```sh
   docker run -it --rm -p 127.0.0.1:3000:3000 -v waha-sessions:/app/.sessions -e WAHA_API_KEY=<your key> --name waha devlikeapro/waha
   ```

   The volume keeps WhatsApp linked after a restart.
2. Open http://localhost:3000/dashboard. Sign in with the username and password that WAHA prints in its startup log.
3. Start the `default` session and scan the QR code from WhatsApp > Linked devices on your phone.
4. In the app, open **Settings** > **WhatsApp** > **Advanced**. Enter `http://localhost:3000` and the key, save, and click **Test connection**.

Before you send to customers, try it once with a second phone of your own:

1. Add a party with the number of that phone, and a sale for it.
2. Send the bill with the PDF. Check that the PDF opens and the amounts are right.
3. Send the bill without the PDF. Check that the text arrives.
4. Send with the one-tap question. Check that the choices show and that you can tap one.
5. Send a payment reminder. Check the balance in it.

WAHA automates WhatsApp Web. It is not an official WhatsApp service. Sending in bulk can get your number restricted.
