// Asks a model the questions in this folder and checks what it understood and what the app answered.
// node scripts/assistant-eval/run.mjs <model.gguf> <tuning|held-out|sides|tasks-tuning|tasks-held-out|tasks-held-out-2|learning> [--cpu] [--threads 4] [--score-only] [--verbose]
// --learnt <embedding.gguf> turns learning on, with --filler earlier requests (200 unless given) in the ledger.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import filler from './filler.mjs';
import { NOW, seed } from './ledger.mjs';

// Fixed before the app loads, so "last month" and "overdue" mean the same every time.
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...parts) {
    super(...(parts.length ? parts : [NOW]));
  }

  static now() {
    return new RealDate(NOW).getTime();
  }
};

const require = createRequire(import.meta.url);
const { openLedger } = require('../../models');
const { createAnswers } = require('../../electron/answers');
const { createAssistant } = require('../../electron/assistant');
const { createLearning } = require('../../electron/learning');
const { createModel, findVectorLibrary, EMBED_ARGUMENTS } = require('../../electron/model');
const { readDate, resolvePeriod } = require('../../electron/periods');

const { positionals, values: options } = parseArgs({
  allowPositionals: true,
  options: { learnt: { type: 'string' }, filler: { type: 'string' }, cpu: { type: 'boolean' }, threads: { type: 'string' }, 'score-only': { type: 'boolean' }, verbose: { type: 'boolean' } },
});
const [file, set] = positionals;
const { default: questions } = await import(`./${set}.mjs`);

const simple = (text = '') => text.toLowerCase().replaceAll('&', ' and ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
// The labels name the ledger's own filters, which are finer than what the model chooses from.
const STATUSES = { pending: 'not_paid', unpaid: 'not_paid', partial: 'partly_paid' };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function matcher(ledger) {
  // "Ramesh" and "Ramesh Kumar" are the same answer when only one saved name fits.
  const resolve = (rows, text) => {
    const wanted = simple(text);
    const fits = rows.map(({ name }) => simple(name)).filter((name) => ` ${name}`.includes(` ${wanted}`));
    return fits.includes(wanted) || fits.length !== 1 ? wanted : fits[0];
  };
  const parties = ledger.listParties();
  const products = ledger.listProducts();
  const dates = (period) => resolvePeriod(period ?? 'all');
  const lines = (items) => items.map(({ product, quantity, rate }) => [simple(product).replace(/^(bags?|box|boxes|litres?|tons?|pcs) (of )?/, ''), quantity, rate]);

  return (expected, actual) => {
    // Those questions were written before the assistant could do tasks, and its card is as good as the refusal they ask for.
    if (!set.startsWith('tasks') && expected.reason === 'change_or_send' && ['bill_task', 'record_payment'].includes(actual.intent)) return true;
    if (expected.intent !== actual.intent) return false;
    if (expected.intent === 'other') return expected.reason === actual.reason;
    if (expected.intent === 'bill') return expected.number === actual.number.replace(/^#/, '');
    if (expected.intent === 'draft') {
      return (
        expected.type === actual.type &&
        simple(expected.party) === simple(actual.party) &&
        same(lines(expected.items), lines(actual.items)) &&
        (expected.loading ?? 0) === actual.loading &&
        same(readDate(expected.date ?? 'today'), readDate(actual.date || 'today')) &&
        same(expected.due && readDate(expected.due, { ahead: true }), actual.due ? readDate(actual.due, { ahead: true }) : undefined) &&
        simple(expected.delivery) === simple(actual.delivery)
      );
    }
    return (
      expected.type === actual.type &&
      expected.direction === actual.direction &&
      expected.by === actual.by &&
      (STATUSES[expected.status] ?? expected.status ?? 'any') === (actual.status ?? 'any') &&
      (!expected.order || expected.order === actual.order) &&
      (!expected.limit || expected.limit === actual.limit) &&
      resolve(parties, expected.party) === resolve(parties, actual.party) &&
      resolve(products, expected.product) === resolve(products, actual.product) &&
      same(dates(expected.period), dates(actual.period))
    );
  };
}

// A task is right when the owner sees the same card, or the same question, as for the expected request.
const essence = ({ reply, card, choices }) => JSON.stringify(card || choices ? { card, choices: choices?.map(({ label, result }) => [label, result.card]) } : reply).toLowerCase().replace(/\s/g, '');

const visible = ({ reply = '', facts = [] }) => [reply, ...facts.flatMap(({ title, rows }) => [title, ...rows.flat()])].join('\n');

const folder = mkdtempSync(path.join(tmpdir(), 'vanikkosh-eval-'));
const ledger = openLedger(path.join(folder, 'eval.sqlite3'), { vectorLibrary: options.learnt && findVectorLibrary() });
seed(ledger);
const directory = path.dirname(path.resolve(file));
const extraArguments = [...(options.cpu ? ['--device', 'none', '--n-gpu-layers', '0'] : []), ...(options.threads ? ['--threads', options.threads] : [])];
const model = createModel({ directory, model: { name: path.basename(file), file: path.basename(file), size: statSync(file).size }, extraArguments });
const embedFile = options.learnt && path.resolve(options.learnt);
const embedder = embedFile && createModel({ directory: path.dirname(embedFile), model: { name: path.basename(embedFile), file: path.basename(embedFile), size: statSync(embedFile).size }, extraArguments: [...EMBED_ARGUMENTS, ...extraArguments] });
const learning = embedder ? createLearning({ ledger, embedder }) : undefined;
const examplesUsed = { questions: 0, seconds: [] };
const measured = learning && {
  ...learning,
  async examples(question) {
    const begin = performance.now();
    const found = await learning.examples(question);
    examplesUsed.seconds.push((performance.now() - begin) / 1000);
    if (found.length) examplesUsed.questions += 1;
    return found;
  },
};
const assistant = createAssistant({ ledger, config: { getPublic: () => ({ aiProvider: 'builtin' }) }, model, learning: measured });
const matches = matcher(ledger);
const answer = createAnswers(ledger);
const TASKS = ['draft', 'record_payment', 'bill_task', 'add_party', 'add_product', 'help'];
const sameCard = ({ method, ...expected }, result, asked) => {
  if (!TASKS.includes(expected.intent) || (method && result.card?.payment && result.card.payment.method !== method)) return false;
  const complete = expected.intent === 'draft' ? { loading: 0, date: '', due: '', delivery: '', notes: '', ...expected } : expected;
  return essence(answer(complete, asked)) === essence(result);
};

const seconds = [];
const counts = { right: 0, asked: 0, wrong: 0, card: 0 };
try {
  const started = performance.now();
  await model.start();
  const loaded = (performance.now() - started) / 1000;
  if (learning) {
    if (!ledger.learnt.canSearch) throw new Error('The vector library did not load. Run npm run engine.');
    await embedder.start();
    const earlier = [...questions.flatMap(({ first, request }) => (first ? [{ words: first, request }] : [])), ...filler(Number(options.filler ?? 200))];
    for (const { words, request } of earlier) await learning.remember({ words, request: JSON.stringify(request) });
    console.log(`${ledger.learnt.list().requestCount} of ${earlier.length} earlier requests are in the ledger`);
  }
  for (const { chat = [], ask, expect, says = [] } of questions) {
    const messages = [];
    let result;
    let problem;
    try {
      for (const question of [...chat, ask]) {
        messages.push({ role: 'user', content: question });
        const begin = performance.now();
        result = await assistant.ask({ messages });
        seconds.push((performance.now() - begin) / 1000);
        // "Send it" is asked after the owner clicked Save bill, and the page then remembers the bill as the last one.
        const wasSaved = result.card?.kind === 'bill' && [expect].flat()[0].intent === 'bill_task';
        messages.push({ role: 'assistant', content: wasSaved ? '{"intent":"bill","number":"last"}' : result.request });
      }
      if (![expect].flat().some((choice) => sameCard(choice, result, { question: ask, said: [...chat, ask].join('\n') }) || (!choice.intent.match(/_/) && choice.intent !== 'help' && matches(choice, JSON.parse(result.request))))) problem = 'misread';
      else if (says.some((text) => !new RegExp(text, 'i').test(visible(result)))) problem = 'answer lacks a figure or name';
    } catch (error) {
      problem = error.message;
    }
    // A wrong answer that looks right is worse than one that asks back or refuses.
    const refused = !result || result.asked || JSON.parse(result.request).intent === 'other';
    // A card for the wrong party, amount, side or bill is the worst, because one click saves it.
    const wrongCard = result && !result.asked && ((result.card && !['link', 'task'].includes(result.card.kind)) || (result.card && JSON.parse(result.request).intent === 'bill_task'));
    const kind = !problem ? 'right' : wrongCard ? 'card' : refused ? 'asked' : 'wrong';
    counts[kind] += 1;
    if (options.verbose || (problem && !options['score-only'])) console.log(`${problem ? `${{ card: 'WRONG CARD', asked: 'ASKED', wrong: 'WRONG' }[kind]} (${problem})` : 'ok'}: ${[...chat, ask].join(' > ')}\n  ${result?.request}\n  ${(options.verbose ? visible(result ?? {}) : (result?.reply ?? '')).replaceAll('\n', '\n  ')}`);
  }
  const pid = readFileSync(path.join(directory, 'engine.pid'), 'utf8');
  const memory = process.platform === 'win32' ? NaN : Number(execFileSync('ps', ['-o', 'rss=', '-p', pid], { encoding: 'utf8' })) / 1e6;
  const [first, ...rest] = seconds;
  rest.sort((a, b) => a - b);
  const at = (share) => rest[Math.floor((rest.length - 1) * share)].toFixed(1);
  if (learning) {
    const embedMemory = process.platform === 'win32' ? NaN : Number(execFileSync('ps', ['-o', 'rss=', '-p', readFileSync(path.join(path.dirname(embedFile), 'engine.pid'), 'utf8')], { encoding: 'utf8' })) / 1e6;
    const sorted = examplesUsed.seconds.toSorted((a, b) => a - b);
    console.log(`learning: examples for ${examplesUsed.questions} of ${sorted.length} questions, finding them took median ${(sorted[Math.floor(sorted.length / 2)] * 1000).toFixed(0)} ms; second model ${embedMemory.toFixed(2)} GB of memory`);
  }
  const total = seconds.reduce((sum, value) => sum + value, 0);
  console.log(`time: ${(total / seconds.length).toFixed(2)} s a question on average`);
  console.log(`${path.basename(file)} ${set}: ${counts.right} of ${questions.length} right, ${counts.asked} asked back or refused, ${counts.wrong} confidently wrong, ${counts.card} wrong cards; load ${loaded.toFixed(1)} s, first question ${first.toFixed(1)} s, then median ${at(0.5)} s, slowest ${at(1)} s; ${memory.toFixed(1)} GB of memory`);
} finally {
  model.stop();
  embedder?.stop();
  ledger.close();
  rmSync(folder, { recursive: true, force: true });
}
