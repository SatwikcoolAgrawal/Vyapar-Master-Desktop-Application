# WhatsApp

[README](../README.md)

Send bills and reminders from your own WhatsApp number, inside the app. You need WhatsApp on your phone. There is nothing to install on the computer.

## Link your phone

You do this once on each computer.

1. Open **Settings** and click **Link WhatsApp**. The app shows a code.
2. On your phone, open WhatsApp > **Linked devices** > **Link a device**.
3. Point the phone at the code. The app says **WhatsApp is linked** when it is ready.

If you cannot scan it, click **I cannot scan the code**. WhatsApp then offers to link with your phone number.

## Send a bill

1. Open the bill and click **Send on WhatsApp**.
2. Read the message and click **Send**. The app sends the message and the PDF, and says when they are sent.

The app uses WhatsApp's own web page out of sight. If something there does not work as expected, the chat opens in the app, with a line that says what is left to do. The app never presses Send twice for the same message.

To remove WhatsApp from the computer, click **Unlink WhatsApp** in **Settings**. Also remove the computer on your phone, under **Linked devices**.

This way of sending is not an official WhatsApp service. WhatsApp can restrict a number that sends to many people. Send only to customers who know you.

## Use a WhatsApp gateway

Most shops do not need this. It adds a one-tap question for the customer, but a computer person has to run a gateway.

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
