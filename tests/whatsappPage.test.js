// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { deliver } from '../electron/whatsappPage';

const TEXT = '*Bill No. 5* 🙏\nTotal: ₹100';
const PDF = { fileName: 'Bill-5.pdf', data: Buffer.from('%PDF-test') };

let clicks;
let broken;
let pasted;

// The parts of WhatsApp's page that the app uses.
function addSent(text) {
  const row = document.createElement('div');
  row.dataset.id = `true_${document.querySelectorAll('.message-out').length}`;
  row.innerHTML = `<div class="message-out">${broken === 'waiting' ? '<span data-icon="msg-time"></span>' : ''}</div>`;
  row.firstChild.innerText = text;
  document.querySelector('#messages').append(row);
}

function drawChat(draft) {
  document.body.innerHTML = `<div id="side"></div><div id="main"><div id="messages"></div><footer><div contenteditable="true"></div>
    ${broken === 'no button' ? '' : '<button><span data-icon="wds-ic-send-filled"></span></button>'}</footer></div>`;
  const box = document.querySelector('[contenteditable]');
  box.innerText = draft;
  document.querySelector('footer button')?.addEventListener('click', () => {
    clicks.push('message');
    if (broken === 'dead button') return;
    addSent(box.innerText);
    box.innerText = '';
  });
  box.addEventListener('paste', (event) => {
    pasted = event.clipboardData.files;
    if (broken === 'no preview') return;
    const preview = document.createElement('div');
    preview.innerHTML = '<div role="button"><span data-icon="send"></span></div>';
    preview.firstChild.addEventListener('click', () => {
      clicks.push('pdf');
      preview.remove();
      addSent(pasted[0].name);
    });
    document.body.append(preview);
  });
}

beforeEach(() => {
  clicks = [];
  broken = null;
  pasted = null;
  // jsdom has no clipboard.
  window.DataTransfer = class {
    files = [];
    items = { add: (file) => this.files.push(file) };
  };
  window.ClipboardEvent = class extends window.Event {
    constructor(type, { clipboardData, ...options }) {
      super(type, options);
      this.clipboardData = clipboardData;
    }
  };
});

const start = (message = {}, reload = vi.fn()) =>
  deliver({ run: async (script) => window.eval(script), reload, message: { text: TEXT, pdf: PDF, ...message }, wait: async () => {} });

test('the message and then the PDF go out, with one press each', async () => {
  // WhatsApp draws stars and emoji in its own way.
  drawChat('Bill No. 5 \nTotal: ₹100');
  addSent('Bill No. 5 Total: ₹100');
  expect(await start()).toEqual({ sent: true });
  expect(clicks).toEqual(['message', 'pdf']);
  expect([pasted[0].name, pasted[0].type, pasted[0].size]).toEqual(['Bill-5.pdf', 'application/pdf', 9]);
});

test('without a PDF only the message goes out', async () => {
  drawChat(TEXT);
  expect(await start({ pdf: null })).toEqual({ sent: true });
  expect(clicks).toEqual(['message']);
});

test('a chat that is not filled in yet is opened once more', async () => {
  drawChat('');
  const reload = vi.fn(() => drawChat(TEXT));
  expect(await start({}, reload)).toEqual({ sent: true });
  expect(reload).toHaveBeenCalledOnce();
});

test.each([
  ['no button', 'message', []],
  ['dead button', 'check message', ['message']],
  ['waiting', 'check message', ['message']],
  ['no preview', 'pdf', ['message']],
])('a page with %s leaves "%s" to the owner, and nothing is pressed again', async (fault, left, pressed) => {
  broken = fault;
  drawChat(TEXT);
  expect(await start()).toEqual({ sent: false, left });
  expect(clicks).toEqual(pressed);
});

test('a chat with other words in the box is never sent', async () => {
  drawChat('Something the owner was writing');
  expect(await start()).toEqual({ sent: false, left: 'message' });
  expect(clicks).toEqual([]);
});
