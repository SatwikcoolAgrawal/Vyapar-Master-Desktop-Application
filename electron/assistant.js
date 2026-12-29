const { z } = require('../models/validation');
const { createAnswers } = require('./answers');
const { PROMPT, correct, grounded, request, requestSchema } = require('./requests');

// Enough for follow-up questions; a longer chat only slows a small model down.
const MAX_HISTORY = 7;
const MAX_REPLY_BYTES = 1024 * 1024;

const completion = z.object({ choices: z.array(z.object({ message: z.looseObject({ content: z.string().nullish() }) })).min(1) });

async function readLimited(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_REPLY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function networkError(error, { aiUrl: url, builtin }) {
  if (error.name === 'TimeoutError') return new Error('The model took too long to answer. Try a shorter question or a smaller model.');
  if (error.cause?.message === 'unexpected redirect') return new Error(`${url} redirects to another address. Enter the final address in Settings.`);
  if (builtin) return new Error('The built-in assistant stopped. Try again.');
  return new Error(`The AI server at ${url} is not reachable. If you use Ollama, start it and try again.`);
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function serverError(status, text, { aiUrl, aiModel }) {
  const body = parseJson(text);
  const detail = String(body?.error?.message ?? body?.error ?? body?.message ?? '').slice(0, 200);
  if (/context size/i.test(detail)) return new Error('This question is longer than the model can read at once. Ask a shorter one.');
  if ([401, 403].includes(status)) return new Error('The AI server rejected the API key. Enter it again in Settings.');
  if (/response_format|json_schema/i.test(detail)) return new Error('This AI server cannot reply in the fixed form the app needs (JSON schema). Choose another server or model in Settings.');
  if (status === 404 && /model/i.test(detail)) return new Error(`The model "${aiModel}" was not found. With Ollama, run: ollama pull ${aiModel}`);
  if (status === 404) return new Error(`Nothing answers at ${aiUrl}/chat/completions. The address usually ends in /v1.`);
  return new Error(`The AI server returned an error (${status}). ${detail}`.trim());
}

// Servers that ignore the schema often wrap the JSON in a code fence or put their thinking before it.
function findJson(content) {
  const text = (content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
  return parseJson(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
}

function readRequest(value) {
  const parsed = request.safeParse(value);
  if (!parsed.success) throw new Error('The model did not reply in the form the app needs. Ask in other words, or choose a larger model.');
  return parsed.data;
}

// After the fixed instructions, so that the model server still reuses what it read of them.
const withExamples = (examples) =>
  examples.length
    ? `${PROMPT}\n\nEarlier requests of this owner, and what each meant. Take only the meaning from them, never a name, number or date:\n${examples.map(({ words, request }) => `${words}\n${request}`).join('\n')}`
    : PROMPT;

const CARD_INTENTS = ['draft', 'record_payment', 'bill_task', 'add_party', 'add_product'];
// Which card it is, on which side of the money and goods, and what has no word of its own to check.
const shapeOf = ({ intent, type, direction, action, full, unit }) => [intent, type, direction, action, full, unit].join();

// The model only turns a question into a request. Every name and amount in the reply comes from the ledger.
function createAssistant({ ledger, config, model, learning, timeoutMs = 180000, builtinTimeoutMs = 600000 }) {
  const answer = createAnswers(ledger);

  async function connect() {
    const settings = config.getPublic();
    if (settings.aiProvider !== 'server') {
      const { url, key, model: aiModel } = await model.start();
      return { aiUrl: url, aiModel, key, builtin: true };
    }
    if (!settings.aiUrl || !settings.aiModel) throw new Error('The assistant is not set up. Add the AI server address and model in Settings.');
    return { aiUrl: settings.aiUrl, aiModel: settings.aiModel, key: config.getSecret('aiApiKey') };
  }

  async function complete({ messages, name, schema, limit }, settings) {
    let response;
    let text;
    try {
      response = await fetch(`${settings.aiUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(settings.key && { Authorization: `Bearer ${settings.key}` }) },
        body: JSON.stringify({ model: settings.aiModel, messages, response_format: { type: 'json_schema', json_schema: { name, schema } }, stream: false, ...(limit && { max_tokens: limit }) }),
        redirect: 'error',
        signal: AbortSignal.timeout(settings.builtin ? builtinTimeoutMs : timeoutMs),
      });
      text = await readLimited(response);
    } catch (error) {
      throw networkError(error, settings);
    }
    if (text === null) throw new Error('The AI server sent a reply that is too large');
    if (!response.ok) throw serverError(response.status, text, settings);
    const body = parseJson(text);
    if (body === null) throw new Error(`The server at ${settings.aiUrl} did not reply with JSON. Check the address, which usually ends in /v1.`);
    const parsed = completion.safeParse(body);
    if (!parsed.success) throw new Error(`The server at ${settings.aiUrl} did not reply like an OpenAI-compatible API. Check the address in Settings.`);
    return parsed.data.choices[0].message.content;
  }

  const askText = async (input) => complete(input, await connect());
  const askJson = async (input) => findJson(await askText(input));

  async function ask({ messages }) {
    const recent = messages.slice(-MAX_HISTORY);
    const question = recent.at(-1).content;
    const previous = request.safeParse(parseJson(recent.at(-2)?.content ?? '')).data;
    const said = recent.filter(({ role }) => role === 'user').map(({ content }) => content).join('\n');
    const settings = await connect();
    const read = async (system) => readRequest(findJson(await complete({ messages: [{ role: 'system', content: system }, ...recent], name: 'request', schema: requestSchema }, settings)));
    // What was learnt goes only to the model on this computer.
    const examples = (settings.builtin && (await learning?.examples(question))) || [];
    let raw = await read(withExamples(examples));
    const leaked = examples.length > 0 && !grounded(raw, said);
    // Examples may improve what is on a card, but never decide which card or which side. So the model is also asked without them.
    if (leaked || (examples.length && CARD_INTENTS.includes(raw.intent))) {
      const plain = await read(PROMPT);
      // A name or number that the owner did not say may be from an example.
      if (leaked || shapeOf(plain) !== shapeOf(raw)) raw = plain;
    }
    const understood = correct(raw, question, previous);
    // The request goes back with the next question, so "and last month?" has something to change.
    // learns tells the page that it may report what the owner confirms.
    return { ...answer(understood, { question, said }), request: JSON.stringify(understood), ...(learning?.isOn() && { learns: true }) };
  }

  // Reading the instructions takes most of the first answer, so the built-in model starts on them when the page opens.
  async function prepare() {
    if (config.getPublic().aiProvider === 'server') return;
    await learning?.prepare();
    await askText({ messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: 'Hello' }], name: 'request', schema: requestSchema, limit: 1 });
  }

  return { ask, askJson, prepare };
}

module.exports = { createAssistant };
