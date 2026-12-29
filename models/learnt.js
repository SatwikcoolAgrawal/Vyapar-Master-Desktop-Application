const { and, asc, desc, eq, inArray, isNotNull, sql } = require('drizzle-orm');
const { learntMessages, learntNames, learntRequests, parties, products } = require('./schema');

const VECTOR_BYTES = 768 * 4;
const MAX_REQUESTS = 2000;
const NOW = sql`(datetime('now'))`;

const normal = (text) => ` ${(text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ')} `;

// The library keeps its own notes in the file, which a restored backup must not be able to set.
function clearVectors(database) {
  if (database.prepare("select 1 from sqlite_master where type = 'table' and name = 'learnt_requests'").get()) {
    database.exec(`delete from learnt_requests where id not in (select id from learnt_requests order by used_at desc, id desc limit ${MAX_REQUESTS})`);
    database.exec('update learnt_requests set vector = null');
  }
  database.exec('drop table if exists _sqliteai_vector');
}

// Only the app can load a library on this connection. SQL itself cannot.
function loadVectors(sqlite, library) {
  if (!library) return false;
  try {
    sqlite.loadExtension(library);
    sqlite.prepare("select vector_init('learnt_requests', 'vector', 'type=FLOAT32,dimension=768,distance=COSINE')").get();
    return true;
  } catch (error) {
    console.error('The vector library does not load:', error.message);
    return false;
  }
}

function createLearnt(db, sqlite, vectorLibrary) {
  const canSearch = loadVectors(sqlite, vectorLibrary);

  // The same words with other capitals are one memory.
  const forgetWords = (words) => db.delete(learntRequests).where(sql`lower(${learntRequests.words}) = lower(${words})`).run();

  function saveRequest({ words, request, vector = null }) {
    db.transaction(() => {
      forgetWords(words);
      db.insert(learntRequests).values({ words, request, vector }).run();
      db.run(sql`delete from learnt_requests where id in (select id from learnt_requests order by used_at desc, id desc limit -1 offset ${MAX_REQUESTS})`);
    });
  }

  // The closest first. similarity is 1 for the same direction and 0 for nothing in common.
  function nearest(vector, limit) {
    if (!canSearch) return [];
    return sqlite
      .prepare(
        `select r.id, r.words, r.request, 1 - v.distance as similarity from vector_full_scan('learnt_requests', 'vector', ?, ?) as v
         join learnt_requests as r on r.id = v.rowid order by v.distance`,
      )
      .all(vector, BigInt(limit));
  }

  const touch = (ids) => db.update(learntRequests).set({ usedAt: NOW }).where(inArray(learntRequests.id, ids)).run();
  const withoutVector = (limit) =>
    db.select({ id: learntRequests.id, words: learntRequests.words }).from(learntRequests).where(sql`vector is null or length(vector) <> ${VECTOR_BYTES}`).limit(limit).all();
  const setVector = (id, vector) => db.update(learntRequests).set({ vector }).where(eq(learntRequests.id, id)).run();

  const nameColumn = { party: learntNames.partyId, product: learntNames.productId };
  const names = (kind) => db.select({ words: learntNames.words, id: nameColumn[kind] }).from(learntNames).where(isNotNull(nameColumn[kind])).all();

  // The same words picked for someone else are not clear any more, so they are forgotten and asked again.
  function learnName(kind, words, id) {
    const column = nameColumn[kind];
    const table = kind === 'party' ? parties : products;
    db.transaction(() => {
      if (!db.select({ id: table.id }).from(table).where(eq(table.id, id)).get()) return;
      const where = and(eq(learntNames.words, words), isNotNull(column));
      const known = db.select().from(learntNames).where(where).get();
      if (!known) db.insert(learntNames).values({ words, [kind === 'party' ? 'partyId' : 'productId']: id }).run();
      else if (known[`${kind}Id`] !== id) db.delete(learntNames).where(where).run();
    });
  }

  // A party or product with a new name may be what such words mean now, so the owner is asked again.
  function forgetNamesLike(kind, name, id) {
    const column = nameColumn[kind];
    const rows = db.select({ id: learntNames.id, words: learntNames.words, target: column }).from(learntNames).where(isNotNull(column)).all();
    const unclear = rows.filter(({ words, target }) => target !== id && normal(words).includes(normal(name))).map((row) => row.id);
    if (unclear.length) db.delete(learntNames).where(inArray(learntNames.id, unclear)).run();
  }

  const forgetName = (kind, words) => db.delete(learntNames).where(and(eq(learntNames.words, words), isNotNull(nameColumn[kind]))).run();

  const message = (kind) => db.select().from(learntMessages).where(eq(learntMessages.kind, kind)).get();
  const saveMessage = ({ kind, template, facts }) =>
    db.insert(learntMessages).values({ kind, template, facts }).onConflictDoUpdate({ target: learntMessages.kind, set: { template, facts } }).run();

  function list(limit = 100) {
    const named = db
      .select({ id: learntNames.id, words: learntNames.words, name: sql`coalesce(${parties.name}, ${products.name})` })
      .from(learntNames)
      .leftJoin(parties, eq(learntNames.partyId, parties.id))
      .leftJoin(products, eq(learntNames.productId, products.id))
      .orderBy(asc(learntNames.words))
      .all();
    return {
      requests: db.select({ id: learntRequests.id, words: learntRequests.words, request: learntRequests.request }).from(learntRequests).orderBy(desc(learntRequests.usedAt), desc(learntRequests.id)).limit(limit).all(),
      requestCount: db.select({ count: sql`count(*)`.mapWith(Number) }).from(learntRequests).get().count,
      names: named,
      messages: db.select({ id: learntMessages.id, kind: learntMessages.kind, template: learntMessages.template }).from(learntMessages).all(),
    };
  }

  const TABLES = { request: learntRequests, name: learntNames, message: learntMessages };
  const remove = ({ kind, id }) => db.delete(TABLES[kind]).where(eq(TABLES[kind].id, id)).run().changes > 0;
  function forgetAll() {
    db.transaction(() => Object.values(TABLES).forEach((table) => db.delete(table).run()));
    // Old pages stay in the file next to the ledger until this.
    sqlite.pragma('wal_checkpoint(TRUNCATE)');
  }

  // Words about a deleted party or product would teach the assistant a name that is gone.
  function forgetMentions(name) {
    const wanted = normal(name);
    const rows = db.select({ id: learntRequests.id, words: learntRequests.words, request: learntRequests.request }).from(learntRequests).all();
    const gone = rows.filter((row) => normal(row.words).includes(wanted) || normal(row.request).includes(wanted)).map((row) => row.id);
    if (gone.length) db.delete(learntRequests).where(inArray(learntRequests.id, gone)).run();
  }

  return { canSearch, saveRequest, nearest, touch, withoutVector, setVector, forgetWords, names, learnName, forgetNamesLike, forgetName, message, saveMessage, list, remove, forgetAll, forgetMentions };
}

module.exports = { clearVectors, createLearnt, MAX_REQUESTS };
