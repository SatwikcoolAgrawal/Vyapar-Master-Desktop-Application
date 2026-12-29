# WhatsApp

[README](../README.md)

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
