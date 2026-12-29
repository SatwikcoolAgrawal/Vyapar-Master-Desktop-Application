// What the app reads and clicks on WhatsApp's page. WhatsApp can change its page at any time, so a miss here
// must only ever lead to the chat being shown to the owner.
const BOX = '#main footer [contenteditable="true"]';
const SEND_ICON = 'span[data-icon*="send"]';
const buttonOf = (icon) => `${icon}?.closest('button, [role="button"]')`;
const PREVIEW_ICON = `[...document.querySelectorAll('${SEND_ICON}')].find((icon) => !icon.closest('#main footer'))`;
const click = (icon) => `(() => { const button = ${buttonOf(icon)}; button?.click(); return Boolean(button); })()`;

const DRAFT = `document.querySelector('${BOX}')?.innerText ?? null`;
const SEND_DRAFT = click(`document.querySelector('#main footer ${SEND_ICON}')`);
const LAST_SENT = `(() => {
  const sent = [...document.querySelectorAll('#main .message-out')];
  const last = sent.at(-1);
  return { id: last?.closest('[data-id]')?.dataset.id ?? String(sent.length), text: last?.innerText ?? '', waiting: Boolean(last?.querySelector('[data-icon="msg-time"]')) };
})()`;
const HAS_PREVIEW = `Boolean(${PREVIEW_ICON})`;
const SEND_PREVIEW = click(PREVIEW_ICON);

const addFile = ({ fileName, data }) => `(() => {
  const bytes = Uint8Array.from(atob('${data.toString('base64')}'), (letter) => letter.charCodeAt(0));
  const files = new DataTransfer();
  files.items.add(new File([bytes], ${JSON.stringify(fileName)}, { type: 'application/pdf' }));
  const box = document.querySelector('${BOX}');
  box?.focus();
  box?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true }));
  return Boolean(box);
})()`;

// WhatsApp redraws stars, spaces and emoji, so only the letters and digits are compared.
const letters = (text) => text.replace(/[^\p{L}\p{N}]/gu, '');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Presses Send once for the message and once for the PDF. A press is never repeated, so nothing can go out twice.
async function deliver({ run, reload, message: { text, pdf }, wait = pause }) {
  async function until(check, seconds) {
    for (let tries = 0; tries < seconds * 2; tries += 1) {
      // The page cannot answer while it moves to another address.
      if (await check().catch(() => false)) return true;
      await wait(500);
    }
    return false;
  }
  const isFilled = async () => letters((await run(DRAFT)) ?? '') === letters(text);
  // The same bill can be sent twice on purpose, so the message must also be a new one.
  const isSent = (words, before) => async () => {
    const last = await run(LAST_SENT);
    return last.id !== before.id && !last.waiting && letters(last.text).includes(letters(words).slice(0, 60));
  };

  // Without a letter or digit there is nothing to recognise the message by.
  if (!letters(text)) return { sent: false, left: 'message' };
  if (!(await until(isFilled, 20))) {
    // Right after linking, WhatsApp can open its first page instead of the chat.
    reload();
    if (!(await until(isFilled, 45))) return { sent: false, left: 'message' };
  }
  const beforeText = await run(LAST_SENT);
  if (!(await run(SEND_DRAFT))) return { sent: false, left: 'message' };
  const isEmpty = async () => letters((await run(DRAFT)) ?? text) === '';
  if (!(await until(isEmpty, 10)) || !(await until(isSent(text, beforeText), 30))) return { sent: false, left: 'check message' };
  if (!pdf) return { sent: true };

  const beforePdf = await run(LAST_SENT);
  if ((await run(HAS_PREVIEW)) || !(await run(addFile(pdf)))) return { sent: false, left: 'pdf' };
  if (!(await until(() => run(HAS_PREVIEW), 15)) || !(await run(SEND_PREVIEW))) return { sent: false, left: 'pdf' };
  return (await until(isSent(pdf.fileName, beforePdf), 60)) ? { sent: true } : { sent: false, left: 'check pdf' };
}

module.exports = { deliver };
