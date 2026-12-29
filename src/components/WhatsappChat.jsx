import { useEffect, useRef, useState } from 'react';
import { Button, FormError, Modal } from './ui';
import { useAction } from './useAction';
import { useToast } from './Toast';

function usePage() {
  const [page, setPage] = useState({ state: 'loading' });
  useEffect(() => {
    let timer;
    let stopped = false;
    const check = async () => {
      const next = await window.UserAPI.whatsapp.page().catch(() => ({ state: 'offline' }));
      if (stopped) return;
      setPage(next);
      timer = setTimeout(check, 1000);
    };
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  return page;
}

// WhatsApp is drawn by the main process on top of this box, so only its place is kept here.
function ChatArea() {
  const box = useRef(null);
  useEffect(() => {
    const place = () => {
      const { x, y, width, height } = box.current.getBoundingClientRect();
      window.UserAPI.whatsapp.place({ x, y, width, height });
    };
    const observer = new ResizeObserver(place);
    observer.observe(box.current);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.UserAPI.whatsapp.place(null);
    };
  }, []);
  return <div ref={box} className="min-h-0 flex-1 bg-wash" />;
}

function LinkPhone({ code, onShowPage }) {
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div className="m-auto flex flex-wrap items-center justify-center gap-x-10 gap-y-6 py-4">
        <img src={code} alt="Code to scan with your phone" className="h-60 w-60 border border-rule bg-white p-3" />
        <div className="max-w-sm">
          <h3 className="text-lg font-semibold">Link your WhatsApp</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
            <li>Open WhatsApp on your phone.</li>
            <li>Open Linked devices, and tap Link a device. It is in Settings on an iPhone, and in the ⋮ menu on Android.</li>
            <li>Point your phone at this code.</li>
          </ol>
          <p className="mt-4 text-sm text-ink-soft">You do this once on this computer. After that, one click sends a bill.</p>
          <p className="mt-2 text-xs text-ink-faint">
            This is not an official WhatsApp service. WhatsApp can restrict a number that sends to many people, so send only to customers who know you.
          </p>
          <Button variant="secondary" className="mt-4" onClick={onShowPage}>
            I cannot scan the code
          </Button>
        </div>
      </div>
    </div>
  );
}

const WAITING = {
  opening: 'Opening WhatsApp…',
  linking: 'Linking your phone… This can take a minute. Keep this open.',
  sending: 'Sending… This can take a minute. Keep this open.',
};

const LEFT = {
  message: 'WhatsApp did not send the message by itself. Read it in the chat and press Send.',
  'check message': 'Look at the chat first. The message may already be sent. If it is not, press Send.',
  pdf: 'The message is sent, but the PDF is not. Click Add PDF, and press Send in the chat.',
  'check pdf': 'The message is sent. Look at the chat to see if the PDF is there too. If it is not, click Add PDF.',
};

// Without a party to send to, it only links the phone.
export default function WhatsappChat({ partyName, hasPdf = false, onOpen, onClose }) {
  const toast = useToast();
  const { state, code } = usePage();
  const [ownPage, setOwnPage] = useState(false);
  const [dragPdf, setDragPdf] = useState(false);
  const [left, setLeft] = useState(null);
  const started = useRef(false);
  const addPdf = useAction(async () => {
    const { added } = await window.UserAPI.whatsapp.addPdf();
    setDragPdf(!added);
  });
  const deliver = useAction(async () => {
    const result = await window.UserAPI.whatsapp.deliver();
    if (!result.sent) {
      setLeft(result.left);
      return;
    }
    toast.success(`Sent to ${partyName} on WhatsApp`);
    onClose();
  });
  const { run: send } = deliver;

  useEffect(() => {
    if (state !== 'ready' || started.current) return;
    started.current = true;
    if (partyName) {
      send();
      return;
    }
    toast.success('WhatsApp is linked');
    onClose();
  }, [partyName, state, send, toast, onClose]);

  // Without this, a page that was never shown would stay in memory until the app closes.
  useEffect(() => () => void window.UserAPI.whatsapp.place(null), []);

  const showsCode = !deliver.busy && state === 'code' && !ownPage;
  const showsPage = !deliver.busy && (state === 'page' || (state === 'code' && ownPage) || (state === 'ready' && left));
  const sending = deliver.busy || (Boolean(partyName) && state === 'ready' && !left && !deliver.error);

  return (
    <Modal
      full={Boolean(showsPage || showsCode)}
      busy={sending}
      title={partyName ? `Send to ${partyName}` : 'Link WhatsApp'}
      onClose={onClose}
      actions={
        <div className="flex flex-wrap gap-2">
          {left && hasPdf && (
            <Button variant="secondary" disabled={addPdf.busy} onClick={addPdf.run}>
              Add PDF
            </Button>
          )}
          {!sending && <Button onClick={onClose}>{left ? 'Done' : 'Close'}</Button>}
        </div>
      }
    >
      {left && (
        <p role="alert" className="mb-3 border-l-2 border-warn bg-warn-wash px-3 py-2 text-sm text-warn">
          {LEFT[left]}
          {dragPdf && ' The folder with the PDF is open. Drag the file into the chat.'}
        </p>
      )}
      <FormError error={addPdf.error ?? deliver.error} />
      {showsPage && <ChatArea />}
      {showsCode && <LinkPhone code={code} onShowPage={() => setOwnPage(true)} />}
      {(sending || state === 'loading' || state === 'linking') && (
        <p role="status" className="py-4 text-sm text-ink-soft">
          {WAITING[!sending && state === 'linking' ? 'linking' : partyName ? 'sending' : 'opening']}
        </p>
      )}
      {!sending && (state === 'offline' || state === 'closed') && (
        <div className="space-y-4 text-sm text-ink-soft">
          <p>WhatsApp did not open, and nothing was sent. Check your internet connection and try again.</p>
          <Button onClick={onOpen}>Try again</Button>
        </div>
      )}
    </Modal>
  );
}
