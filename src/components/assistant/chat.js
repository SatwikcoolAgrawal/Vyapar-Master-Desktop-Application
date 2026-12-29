import { useSyncExternalStore } from 'react';

// The assistant accepts 30 messages; an odd number keeps a question first and last.
const MAX_MESSAGES = 29;
export const MAX_LENGTH = 4000;

const EMPTY = { messages: [], question: '', busy: false, error: null };
const listeners = new Set();
// Kept outside the page, so a saved card is still saved when the page is left and opened again.
let state = EMPTY;
let nextId = 1;
let chatNumber = 0;

function update(change) {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useChat = () => useSyncExternalStore(subscribe, () => state);
export const setQuestion = (question) => update({ question });
export const updateMessage = (id, change) => update({ messages: state.messages.map((message) => (message.id === id ? { ...message, ...change } : message)) });
export const addReply = (message) => update({ messages: [...state.messages, { ...message, id: nextId++, role: 'assistant' }] });

export const billOf = ({ id, label, type, partyId, partyName, orderDate, totalPaise, balancePaise }) => ({ id, label, type, partyId, partyName, orderDate, totalPaise, balancePaise });
// "Send it" in the next question then means this bill, and the model still learns nothing from the ledger.
export const savedBill = (entry) => ({ done: billOf(entry), request: JSON.stringify({ intent: 'bill', number: 'last' }) });

export function clearChat() {
  chatNumber += 1;
  state = EMPTY;
  update({});
}

// The model gets back the request it made, not the answer, so ledger data never reaches it.
const toRequest = (messages) =>
  messages
    .filter(({ role, request }) => role === 'user' || request)
    .slice(-MAX_MESSAGES)
    .map(({ role, content, request }) => ({ role, content: (request ?? content).slice(0, MAX_LENGTH) }));

export async function answerLast() {
  if (state.busy) return;
  const chat = chatNumber;
  update({ busy: true, error: null });
  try {
    const { reply, ...answer } = await window.UserAPI.assistant.ask({ messages: toRequest(state.messages) });
    if (chat !== chatNumber) return;
    addReply({ content: reply, ...answer });
    update({ busy: false });
  } catch (error) {
    if (chat === chatNumber) update({ busy: false, error });
  }
}

export function send(text) {
  const content = text.trim();
  if (!content || state.busy) return false;
  const { messages } = state;
  // A question that failed is replaced, so the model is not sent it twice.
  const earlier = messages.at(-1)?.role === 'user' ? messages.slice(0, -1) : messages;
  update({ messages: [...earlier, { id: nextId++, role: 'user', content }], question: '' });
  answerLast();
  return true;
}

// Runs what a card is for, once. The lock is taken before the first wait, so a double click or a second visit cannot save twice.
export async function runCard(id, action) {
  const message = state.messages.find((item) => item.id === id);
  if (!message || message.saving || message.done) return;
  updateMessage(id, { saving: true, error: null });
  try {
    // The button that was clicked is gone after this, so the focus moves to the message.
    updateMessage(id, { ...(await action()), saving: false, focus: true });
  } catch (error) {
    updateMessage(id, { saving: false, error });
  }
}
