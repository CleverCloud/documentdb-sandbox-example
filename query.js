import JSON5 from 'json5';
import { BSON, ObjectId } from 'mongodb';

const { EJSON } = BSON;

// Runs a mongosh-like statement against the sandbox database:
//   db.cities.find({ population: { $gt: 100000 } }).sort({ population: -1 }).limit(3)
//   db.runCommand({ ping: 1 })
//   db.getCollectionNames()

const CURSOR_METHODS = new Set(['sort', 'limit', 'skip', 'project', 'toArray']);
const COLLECTION_METHODS = new Set([
  'aggregate', 'bulkWrite', 'countDocuments', 'createIndex', 'createIndexes', 'deleteMany', 'deleteOne', 'distinct', 'drop',
  'dropIndex', 'dropIndexes', 'estimatedDocumentCount', 'find', 'findOne', 'findOneAndDelete', 'findOneAndReplace', 'findOneAndUpdate',
  'indexes', 'insertMany', 'insertOne', 'rename', 'replaceOne', 'updateMany', 'updateOne', 'watch',
]);
const DATABASE_METHODS = new Set(['runCommand', 'command', 'getCollectionNames', 'createCollection', 'stats', 'dropCollection']);

// Turns mongosh helpers into Extended JSON before parsing
const desugar = (source) =>
  source
    .replace(/ObjectId\((['"])([0-9a-f]{24})\1\)/g, '{"$oid":"$2"}')
    .replace(/ISODate\((['"])([^'"]+)\1\)/g, '{"$date":"$2"}')
    .replace(/new Date\((['"])([^'"]+)\1\)/g, '{"$date":"$2"}')
    .replace(/new Date\(\)/g, `{"$date":"${new Date().toISOString()}"}`)
    .replace(/(?<=[:,[(]\s*)\/((?:\\.|[^/\\])+)\/([a-z]*)/g, (match, pattern, flags) => JSON.stringify({ $regex: pattern, $options: flags }));

const parseArguments = (raw) => {
  if (raw.trim() === '') return [];
  return EJSON.deserialize(JSON5.parse(`[${desugar(raw)}]`), { relaxed: true });
};

// Splits `name(args).name(args)` into calls, honouring nested brackets and strings
const parseCalls = (source) => {
  const calls = [];
  let index = 0;
  while (index < source.length) {
    const match = /^\.?([A-Za-z_$][\w$]*)\(/.exec(source.slice(index));
    if (!match) throw new Error(`unexpected input near "${source.slice(index, index + 20)}"`);
    index += match[0].length;
    let depth = 1;
    let quote = null;
    const start = index;
    while (index < source.length && depth > 0) {
      const char = source[index];
      if (quote) {
        if (char === '\\') index += 1;
        else if (char === quote) quote = null;
      } else if (char === '"' || char === "'") quote = char;
      else if ('([{'.includes(char)) depth += 1;
      else if (')]}'.includes(char)) depth -= 1;
      index += 1;
    }
    if (depth !== 0) throw new Error('unbalanced brackets');
    calls.push({ name: match[1], args: parseArguments(source.slice(start, index - 1)) });
  }
  return calls;
};

export const parseStatement = (statement) => {
  const source = statement.trim().replace(/;$/, '');
  const target = /^db\.(?:([A-Za-z_][\w.-]*?)\.)?(?=[A-Za-z_$][\w$]*\()/.exec(source);
  if (!target) throw new Error('statements start with db.<collection>.<method>(...) or db.<method>(...)');
  const calls = parseCalls(source.slice(target[0].length));
  const collection = target[1];
  if (collection === undefined && !DATABASE_METHODS.has(calls[0].name)) {
    // db.find(...) has no meaning, but db.cities.find(...) written as db.getCollection is not supported either
    throw new Error(`unknown database method "${calls[0].name}", use one of: ${[...DATABASE_METHODS].join(', ')}`);
  }
  if (collection !== undefined && !COLLECTION_METHODS.has(calls[0].name)) {
    throw new Error(`unknown collection method "${calls[0].name}", use one of: ${[...COLLECTION_METHODS].join(', ')}`);
  }
  return { collection, calls };
};

export const runStatement = async (db, statement) => {
  const { collection, calls } = parseStatement(statement);
  const [first, ...chain] = calls;

  if (collection === undefined) {
    if (chain.length) throw new Error('database methods can\'t be chained');
    switch (first.name) {
      case 'runCommand':
      case 'command':
        return db.command(first.args[0]);
      case 'getCollectionNames':
        return (await db.listCollections().toArray()).map((c) => c.name).sort();
      case 'createCollection':
        await db.createCollection(first.args[0], first.args[1]);
        return { ok: 1 };
      case 'dropCollection':
        return { dropped: await db.collection(first.args[0]).drop() };
      case 'stats':
        return db.command({ dbStats: 1 });
      default:
        throw new Error(`unsupported method ${first.name}`);
    }
  }

  const coll = db.collection(collection);
  if (first.name === 'watch') {
    // Change streams open a cursor: read one event so the gateway's answer surfaces
    const stream = coll.watch(...first.args);
    try {
      return await stream.tryNext();
    } finally {
      await stream.close();
    }
  }
  let value = coll[first.name](...first.args);
  for (const call of chain) {
    if (!CURSOR_METHODS.has(call.name) || typeof value?.[call.name] !== 'function') {
      throw new Error(`can't call .${call.name}() here`);
    }
    value = value[call.name](...call.args);
  }
  const result = await value;
  if (result && typeof result.toArray === 'function') return result.toArray();
  return result;
};

export const serialize = (value) => EJSON.stringify(value, { relaxed: true }, 2);
export { ObjectId };
