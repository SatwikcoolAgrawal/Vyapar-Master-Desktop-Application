import { useSyncExternalStore } from 'react';

// The assistant accepts 30 messages; an odd number keeps a question first and last.
const MAX_MESSAGES = 29;
export const MAX_LENGTH = 4000;

const EMPTY = { messages: [], question: '', busy: false, error: null, wrong: undefined };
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
    const words = state.messages.findLast(({ role }) => role === 'user').content;
    const { reply, learns, ...answer } = await window.UserAPI.assistant.ask({ messages: toRequest(state.messages) });
    if (chat !== chatNumber) return;
    addReply({ content: reply, ...answer, ...(learns && { learn: { words, request: answer.request, ...(state.wrong && { wrong: state.wrong }) } }) });
    update({ busy: false, wrong: undefined });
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

// Learning must never get in the way of what the owner did, so a failure here is silent.
const quietly = (call) => call?.catch(() => {});

// Tells the assistant what the owner confirmed: the card as saved, or no card for an answer that was only read.
export function learnSaved(id, saved) {
  const { learn, card } = state.messages.find((item) => item.id === id) ?? {};
  if (!learn) return;
  const isUsed = ({ kind, id: target }) => (kind === 'party' ? saved?.partyId === undefined || saved.partyId === target : saved?.items?.some(({ productId }) => productId === undefined || productId === target));
  const picked = card?.picked?.filter(isUsed);
  // A word that was taken for one party and saved for another is not clear, so it is asked again.
  for (const { kind, words, name } of card?.means ?? []) {
    const stillMeant = kind === 'party' ? !saved?.partyName || saved.partyName === name : saved?.items?.some(({ productName }) => productName === name);
    if (!stillMeant) quietly(window.UserAPI.learning?.forgetName({ kind, words }));
  }
  const { type, items, loadingChargePaise, amountPaise } = saved ?? {};
  const { wrong, ...confirmed } = learn;
  const lesson = {
    ...confirmed,
    ...(items && { saved: { kind: 'bill', type, items, loadingChargePaise } }),
    ...(amountPaise && { saved: { kind: 'payment', type, amountPaise } }),
    ...(picked?.length && { picked }),
  };
  quietly(window.UserAPI.learning?.remember(lesson));
  // The next question can be about something else, so only the owner knows if both meant the same.
  if (wrong) updateMessage(id, { sameAs: { ...lesson, wrong } });
}

export function answerSame(id, isSame) {
  const { sameAs } = state.messages.find((item) => item.id === id);
  updateMessage(id, { sameAs: undefined, focus: true });
  if (isSame) quietly(window.UserAPI.learning?.remember(sameAs));
}

export function markWrong(id) {
  const { learn } = state.messages.find((item) => item.id === id);
  // The card goes with it, so that a wrong one cannot be saved by mistake.
  updateMessage(id, { learn: undefined, card: undefined, choices: undefined, marked: 'wrong', focus: true });
  update({ wrong: learn.words });
  quietly(window.UserAPI.learning?.reject(learn.words));
}

export function markRight(id) {
  learnSaved(id);
  updateMessage(id, { learn: undefined, marked: 'right', focus: true });
}

// The owner does not want these words read that way, so the question is answered again without it.
export async function forgetMeaning(id, { kind, words }) {
  await window.UserAPI.learning.forgetName({ kind, words });
  update({ messages: state.messages.filter((message) => message.id !== id) });
  answerLast();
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
