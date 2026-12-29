const { MAX_LEARNT_WORDS, z } = require('../models/validation');
const { readNumbers, words: plainWords } = require('./names');
const { grounded, request: requestShape } = require('./requests');

// Below this, gemma also finds earlier requests that mean something else.
const SIMILAR = 0.86;
const MAX_EXAMPLES = 3;
const MAX_EMBEDDED_CHARACTERS = 1000;
const BATCH = 32;
// A refusal, or a bill that is known by its number, teaches nothing about the next request.
const NOT_LEARNT = ['other', 'bill'];
const PREFIX = 'task: sentence similarity | query: ';

const embeddings = z.object({ data: z.array(z.object({ embedding: z.array(z.number()).length(768) })) });

function parseRequest(text) {
  try {
    return requestShape.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}

// The request with what the owner changed on the card, as far as their own words can give it. Null when they cannot.
function asSaved(understood, saved) {
  if (!saved) return understood;
  if (saved.kind === 'payment') {
    if (understood.intent !== 'record_payment') return null;
    const direction = saved.type === 'sale' ? 'received' : 'paid';
    // Zero stays zero: the amount was then the whole due, or asked for.
    return { ...understood, direction, amount: understood.amount && saved.amountPaise / 100 };
  }
  if (understood.intent !== 'draft' || understood.items.length !== saved.items.length) return null;
  // A number that the model left in a product name, such as a rate, would be learnt as part of the name.
  const misread = understood.items.some(({ product }, index) => readNumbers(product).some((number) => !readNumbers(saved.items[index].productName).includes(number)));
  if (misread) return null;
  const items = understood.items.map((item, index) => {
    const { quantity, unitPricePaise } = saved.items[index];
    // A rate that was not said came from the saved product or from the price question.
    const rate = !item.rate || Math.round(item.rate * 100) === unitPricePaise || Math.round((item.rate / quantity) * 100) === unitPricePaise ? item.rate : unitPricePaise / 100;
    return { ...item, quantity, rate };
  });
  return { ...understood, type: saved.type, items, loading: saved.loadingChargePaise / 100 };
}

function createLearning({ ledger, embedder, timeoutMs = 60000 }) {
  const store = ledger.learnt;
  const isOn = () => ledger.getSettings().learning !== 'off';
  const isReady = async () => store.canSearch && (await embedder.status()).state === 'ready';

  // Null when the second model is not there or does not answer. The assistant then works as before.
  async function embed(texts) {
    if (!(await isReady())) return null;
    const { url, key } = await embedder.start();
    const response = await fetch(`${url}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ input: texts.map((text) => PREFIX + text.slice(0, MAX_EMBEDDED_CHARACTERS)) }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`The second model returned ${response.status}`);
    return embeddings.parse(await response.json()).data.map(({ embedding }) => Buffer.from(Float32Array.from(embedding).buffer));
  }

  let filling = null;
  // Vectors are missing after a restore and for words saved before the second model was downloaded.
  async function fill() {
    for (let rows = store.withoutVector(BATCH); rows.length; rows = store.withoutVector(BATCH)) {
      const vectors = await embed(rows.map(({ words }) => words));
      if (!vectors) return;
      rows.forEach(({ id }, index) => store.setVector(id, vectors[index]));
    }
  }
  const fillOnce = () => (filling ??= fill().finally(() => (filling = null)));

  async function examples(question) {
    try {
      if (!isOn() || !(await isReady())) return [];
      await fillOnce();
      const [vector] = await embed([question]);
      const near = store.nearest(vector, MAX_EXAMPLES).filter(({ similarity }) => similarity >= SIMILAR);
      const usable = near.flatMap(({ id, words, request }) => {
        const understood = parseRequest(request);
        // A restored backup can hold anything, so an example is checked again before the model sees it.
        return words.length <= MAX_LEARNT_WORDS && understood && !NOT_LEARNT.includes(understood.intent) && grounded(understood, words) ? [{ id, words: words.replace(/\s+/g, ' '), request: JSON.stringify(understood) }] : [];
      });
      if (usable.length) store.touch(usable.map(({ id }) => id));
      return usable.map(({ words, request }) => ({ words, request }));
    } catch (error) {
      console.error('Learnt requests were not used:', error.message);
      return [];
    }
  }

  async function prepare() {
    try {
      if (isOn() && (await isReady())) {
        await embedder.start();
        await fillOnce();
      }
    } catch (error) {
      console.error('The second model did not start:', error.message);
    }
  }

  async function keep(words, understood) {
    // Fewer than three words is an answer to a question, and says nothing without the question.
    if (words.length > MAX_LEARNT_WORDS || plainWords(words).split(' ').length < 3 || !grounded(understood, words)) return false;
    // Without a vector the words are still kept, and get one later.
    const vectors = await embed([words]).catch(() => null);
    store.saveRequest({ words, request: JSON.stringify(understood), vector: vectors?.[0] });
    return true;
  }

  async function remember({ words, wrong, request, saved, picked = [] }) {
    if (!isOn()) return false;
    for (const pick of picked) {
      const said = plainWords(pick.words);
      // A number in such words is more often a rate or a quantity than a part of the name.
      if (said && !/\d/.test(said)) store.learnName(pick.kind, said, pick.id);
    }
    const understood = parseRequest(request);
    const final = understood && asSaved(understood, saved);
    if (!final || NOT_LEARNT.includes(final.intent)) return false;
    const kept = await keep(words, final);
    if (wrong) await keep(wrong, final);
    return kept;
  }

  return {
    isOn,
    examples,
    prepare,
    remember,
    reject: (words) => store.forgetWords(words),
    forgetName: ({ kind, words }) => store.forgetName(kind, plainWords(words)),
    list: () => store.list(),
    remove: (item) => store.remove(item),
    forget: () => store.forgetAll(),
  };
}

module.exports = { asSaved, createLearning, SIMILAR };
