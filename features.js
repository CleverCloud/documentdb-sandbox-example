// Feature catalog: every entry runs against the visitor's sandbox database and reports
// what the DocumentDB gateway answers. `known` documents the status observed on Clever Cloud
// so the page can flag incompatibilities before a single test runs. Statuses follow DocumentDB 1.2
// (v1.2-0); `since` marks the entries this release line added or changed.

const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const seedCities = async (db) => {
  const cities = db.collection('cities');
  await cities.deleteMany({});
  await cities.insertMany([
    { name: 'Nantes', country: 'FR', population: 320000, loc: { type: 'Point', coordinates: [-1.5536, 47.2184] } },
    { name: 'Paris', country: 'FR', population: 2100000, loc: { type: 'Point', coordinates: [2.3522, 48.8566] } },
    { name: 'Lyon', country: 'FR', population: 520000, loc: { type: 'Point', coordinates: [4.8357, 45.764] } },
    { name: 'Berlin', country: 'DE', population: 3600000, loc: { type: 'Point', coordinates: [13.405, 52.52] } },
  ]);
  return cities;
};

// DocumentDB release the `known` statuses describe
export const reference = '1.2';

export const categories = ['Server', 'CRUD', 'Aggregation', 'Indexes', 'Transactions', 'Collections', 'Search', 'Administration'];

export const features = [
  {
    id: 'hello',
    category: 'Server',
    name: 'hello / wire protocol',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/hello/',
    description: 'Topology, wire protocol range and engine version announced by the gateway',
    known: 'supported',
    run: async ({ db }) => db.command({ hello: 1 }),
  },
  {
    id: 'buildInfo',
    category: 'Server',
    name: 'buildInfo',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/buildInfo/',
    description: 'MongoDB version reported to drivers',
    known: 'supported',
    run: async ({ db }) => db.command({ buildInfo: 1 }),
  },
  {
    id: 'listCommands',
    category: 'Server',
    name: 'listCommands',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/listCommands/',
    description: 'Every command the gateway accepts',
    known: 'supported',
    run: async ({ db }) => Object.keys((await db.command({ listCommands: 1 })).commands).sort(),
  },
  {
    id: 'insertOne',
    category: 'CRUD',
    name: 'insertOne',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.insertOne/',
    description: 'Insert one document and get its generated _id',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const { insertedId } = await cities.insertOne({ name: 'Bordeaux', country: 'FR', population: 260000 });
      return { insertedId, count: await cities.countDocuments() };
    },
  },
  {
    id: 'insertMany',
    category: 'CRUD',
    name: 'insertMany',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.insertMany/',
    description: 'Insert four cities with a GeoJSON point each',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return { count: await cities.countDocuments() };
    },
  },
  {
    id: 'findOne',
    category: 'CRUD',
    name: 'findOne',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.findOne/',
    description: 'Fetch a single document by field and by _id',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const byName = await cities.findOne({ name: 'Lyon' });
      const byId = await cities.findOne({ _id: byName._id }, { projection: { _id: 0, name: 1 } });
      return { byName, byId };
    },
  },
  {
    id: 'find',
    category: 'CRUD',
    name: 'find with filter, sort and projection',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.find/',
    description: 'Cities above one million inhabitants, sorted by population',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities.find({ population: { $gt: 1000000 } }).sort({ population: -1 }).project({ _id: 0, name: 1, population: 1 }).toArray();
    },
  },
  {
    id: 'updateOne',
    category: 'CRUD',
    name: 'updateOne and upsert',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.updateOne/',
    description: 'Update one document, then upsert a missing one',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const update = await cities.updateOne({ name: 'Nantes' }, { $set: { river: 'Loire' } });
      const upsert = await cities.updateOne({ name: 'Lille' }, { $setOnInsert: { country: 'FR', population: 230000 } }, { upsert: true });
      return { modified: update.modifiedCount, upsertedId: upsert.upsertedId, count: await cities.countDocuments() };
    },
  },
  {
    id: 'replaceOne',
    category: 'CRUD',
    name: 'replaceOne',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.replaceOne/',
    description: 'Replace a whole document, keeping its _id',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await cities.replaceOne({ name: 'Berlin' }, { name: 'Berlin', country: 'DE', population: 3700000, capital: true });
      return cities.findOne({ name: 'Berlin' }, { projection: { _id: 0 } });
    },
  },
  {
    id: 'deleteOne',
    category: 'CRUD',
    name: 'deleteOne and deleteMany',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.deleteMany/',
    description: 'Delete one document, then every French city',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const one = await cities.deleteOne({ name: 'Berlin' });
      const many = await cities.deleteMany({ country: 'FR' });
      return { deletedOne: one.deletedCount, deletedMany: many.deletedCount, remaining: await cities.countDocuments() };
    },
  },
  {
    id: 'updateMany',
    category: 'CRUD',
    name: 'updateMany with $inc and $set',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.updateMany/',
    description: 'Increment the population of every French city',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const result = await cities.updateMany({ country: 'FR' }, { $inc: { population: 1000 }, $set: { updated: true } });
      return { matched: result.matchedCount, modified: result.modifiedCount };
    },
  },
  {
    id: 'findOneAndUpdate',
    category: 'CRUD',
    name: 'findOneAndUpdate',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.findOneAndUpdate/',
    description: 'Atomically flag a city and return the new document',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities.findOneAndUpdate({ name: 'Paris' }, { $set: { capital: true } }, { returnDocument: 'after', projection: { _id: 0 } });
    },
  },
  {
    id: 'bulkWrite',
    category: 'CRUD',
    name: 'bulkWrite',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.bulkWrite/',
    description: 'Mixed insert, update and delete operations in one call',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const result = await cities.bulkWrite([
        { insertOne: { document: { name: 'Rennes', country: 'FR', population: 220000 } } },
        { updateOne: { filter: { name: 'Lyon' }, update: { $set: { river: 'Rhône' } } } },
        { deleteOne: { filter: { name: 'Berlin' } } },
      ]);
      return { inserted: result.insertedCount, modified: result.modifiedCount, deleted: result.deletedCount };
    },
  },
  {
    id: 'distinct',
    category: 'CRUD',
    name: 'distinct and countDocuments',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.distinct/',
    description: 'Distinct countries and document count',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return { countries: await cities.distinct('country'), count: await cities.countDocuments({ country: 'FR' }) };
    },
  },
  {
    id: 'pipelineBasics',
    category: 'Aggregation',
    name: '$match, $project, $addFields, $sort, $limit',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation-pipeline/',
    description: 'The everyday pipeline stages on French cities',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities
        .aggregate([
          { $match: { country: 'FR' } },
          { $addFields: { millions: { $round: [{ $divide: ['$population', 1000000] }, 2] } } },
          { $project: { _id: 0, name: 1, millions: 1 } },
          { $sort: { millions: -1 } },
          { $limit: 2 },
        ])
        .toArray();
    },
  },
  {
    id: 'unwind',
    category: 'Aggregation',
    name: '$unwind',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/unwind/',
    description: 'One output document per array element',
    known: 'supported',
    run: async ({ db }) => {
      const teams = db.collection('teams');
      await teams.deleteMany({});
      await teams.insertOne({ name: 'DBaaS', members: ['Ada', 'Linus', 'Grace'] });
      return teams.aggregate([{ $unwind: '$members' }, { $project: { _id: 0, name: 1, member: '$members' } }]).toArray();
    },
  },
  {
    id: 'group',
    category: 'Aggregation',
    name: '$group, $sort, $project',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/group/',
    description: 'Total population per country',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities.aggregate([{ $group: { _id: '$country', population: { $sum: '$population' }, cities: { $sum: 1 } } }, { $sort: { population: -1 } }]).toArray();
    },
  },
  {
    id: 'lookup',
    category: 'Aggregation',
    name: '$lookup',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/lookup/',
    description: 'Join cities with a countries collection',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const countries = db.collection('countries');
      await countries.deleteMany({});
      await countries.insertMany([{ code: 'FR', name: 'France' }, { code: 'DE', name: 'Germany' }]);
      return cities
        .aggregate([
          { $lookup: { from: 'countries', localField: 'country', foreignField: 'code', as: 'countryDoc' } },
          { $project: { _id: 0, name: 1, country: { $first: '$countryDoc.name' } } },
        ])
        .toArray();
    },
  },
  {
    id: 'facet',
    category: 'Aggregation',
    name: '$facet and $bucket',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/facet/',
    description: 'Several sub-pipelines in one pass',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities
        .aggregate([
          {
            $facet: {
              byCountry: [{ $group: { _id: '$country', count: { $sum: 1 } } }],
              bySize: [{ $bucket: { groupBy: '$population', boundaries: [0, 500000, 1000000, 5000000], default: 'other', output: { count: { $sum: 1 } } } }],
            },
          },
        ])
        .toArray();
    },
  },
  {
    id: 'unionWith',
    category: 'Aggregation',
    name: '$unionWith',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/unionWith/',
    description: 'Concatenate two collections in a pipeline',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await db.collection('villages').deleteMany({});
      await db.collection('villages').insertMany([{ name: 'Clisson', population: 7000 }]);
      return cities.aggregate([{ $project: { _id: 0, name: 1 } }, { $unionWith: { coll: 'villages', pipeline: [{ $project: { _id: 0, name: 1 } }] } }]).toArray();
    },
  },
  {
    id: 'merge',
    category: 'Aggregation',
    name: '$merge and $out',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/merge/',
    description: 'Write pipeline results into other collections',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await cities.aggregate([{ $group: { _id: '$country', population: { $sum: '$population' } } }, { $merge: { into: 'population_by_country' } }]).toArray();
      await cities.aggregate([{ $match: { country: 'FR' } }, { $out: 'french_cities' }]).toArray();
      return { population_by_country: await db.collection('population_by_country').countDocuments(), french_cities: await db.collection('french_cities').countDocuments() };
    },
  },
  {
    id: 'graphLookup',
    category: 'Aggregation',
    name: '$graphLookup',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/graphLookup/',
    description: 'Recursive traversal of a reports-to hierarchy',
    known: 'supported',
    run: async ({ db }) => {
      const staff = db.collection('staff');
      await staff.deleteMany({});
      await staff.insertMany([{ _id: 'ceo' }, { _id: 'cto', reportsTo: 'ceo' }, { _id: 'dev', reportsTo: 'cto' }]);
      return staff.aggregate([{ $match: { _id: 'dev' } }, { $graphLookup: { from: 'staff', startWith: '$reportsTo', connectFromField: 'reportsTo', connectToField: '_id', as: 'chain' } }, { $project: { chain: '$chain._id' } }]).toArray();
    },
  },
  {
    id: 'setWindowFields',
    category: 'Aggregation',
    name: '$setWindowFields',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/setWindowFields/',
    description: 'Running total of population ordered by size',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities.aggregate([{ $setWindowFields: { sortBy: { population: 1 }, output: { runningTotal: { $sum: '$population', window: { documents: ['unbounded', 'current'] } } } } }, { $project: { _id: 0, name: 1, runningTotal: 1 } }]).toArray();
    },
  },
  {
    id: 'dateTrunc',
    category: 'Aggregation',
    name: '$dateTrunc by day',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/aggregation/dateTrunc/',
    description: 'Group events by calendar day in a time zone',
    known: 'supported',
    since: '1.2',
    note: 'Since DocumentDB 1.2, unit "day" keeps exact calendar days and time zone boundaries (PostgreSQL date_bin).',
    run: async ({ db }) => {
      const events = db.collection('events');
      await events.deleteMany({});
      await events.insertMany([
        { at: new Date('2026-03-28T22:30:00Z'), kind: 'login' },
        { at: new Date('2026-03-29T01:30:00Z'), kind: 'login' },
        { at: new Date('2026-03-29T12:00:00Z'), kind: 'logout' },
      ]);
      return events
        .aggregate([
          { $group: { _id: { $dateTrunc: { date: '$at', unit: 'day', timezone: 'Europe/Paris' } }, events: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ])
        .toArray();
    },
  },
  {
    id: 'createIndex',
    category: 'Indexes',
    name: 'createIndex, listIndexes and dropIndex',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.createIndex/',
    description: 'The index lifecycle on one field',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await cities.dropIndexes();
      const name = await cities.createIndex({ population: -1 });
      const before = (await cities.indexes()).map((index) => index.name);
      await cities.dropIndex(name);
      const after = (await cities.indexes()).map((index) => index.name);
      return { created: name, before, after };
    },
  },
  {
    id: 'indexes',
    category: 'Indexes',
    name: 'Unique, compound and partial indexes',
    doc: 'https://www.mongodb.com/docs/manual/indexes/',
    description: 'Create three indexes and list them',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await cities.dropIndexes();
      await cities.createIndex({ name: 1 }, { unique: true });
      await cities.createIndex({ country: 1, population: -1 });
      await cities.createIndex({ population: 1 }, { partialFilterExpression: { country: 'FR' } });
      return (await cities.indexes()).map((index) => ({ name: index.name, key: index.key, unique: index.unique, partialFilterExpression: index.partialFilterExpression }));
    },
  },
  {
    id: 'ttl',
    category: 'Indexes',
    name: 'TTL index',
    doc: 'https://www.mongodb.com/docs/manual/core/index-ttl/',
    description: 'Documents expire after a delay; the purge runs in the background',
    known: 'supported',
    run: async ({ db }) => {
      const events = db.collection('events');
      await events.deleteMany({});
      await events.dropIndexes();
      await events.createIndex({ at: 1 }, { expireAfterSeconds: 60 });
      await events.insertOne({ at: new Date(), kind: 'ping' });
      return (await events.indexes()).filter((index) => index.expireAfterSeconds !== undefined);
    },
  },
  {
    id: 'collMod',
    category: 'Indexes',
    name: 'collMod: rename an index, convert it to TTL',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/collMod/',
    description: 'Rename an existing index, then turn it into a TTL index without rebuilding it',
    known: 'supported',
    since: '1.1',
    note: 'Index rename (newName, with name and keyPattern) arrived in DocumentDB 1.1, TTL conversion of an existing single-field index in 1.0.',
    run: async ({ db }) => {
      const events = db.collection('events');
      await events.deleteMany({});
      await events.dropIndexes();
      await events.insertOne({ at: new Date(), kind: 'ping' });
      await events.createIndex({ at: 1 }, { name: 'at_1' });
      await db.command({ collMod: 'events', index: { name: 'at_1', keyPattern: { at: 1 }, newName: 'by_date' } });
      await db.command({ collMod: 'events', index: { name: 'by_date', expireAfterSeconds: 3600 } });
      return (await events.indexes()).map((index) => ({ name: index.name, key: index.key, expireAfterSeconds: index.expireAfterSeconds }));
    },
  },
  {
    id: 'wildcard',
    category: 'Indexes',
    name: 'Wildcard index',
    doc: 'https://www.mongodb.com/docs/manual/core/indexes/index-types/index-wildcard/',
    description: 'Index every field of the documents',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await cities.dropIndexes();
      return { name: await cities.createIndex({ '$**': 1 }) };
    },
  },
  {
    id: 'geo',
    category: 'Indexes',
    name: '2dsphere index and $near',
    doc: 'https://www.mongodb.com/docs/manual/core/indexes/index-types/index-geospatial/',
    description: 'Cities closest to Nantes',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await cities.dropIndexes();
      await cities.createIndex({ loc: '2dsphere' });
      return cities.find({ loc: { $near: { $geometry: { type: 'Point', coordinates: [-1.5536, 47.2184] }, $maxDistance: 500000 } } }).project({ _id: 0, name: 1 }).toArray();
    },
  },
  {
    id: 'transactionCommit',
    category: 'Transactions',
    name: 'Multi-document transaction (commit)',
    doc: 'https://www.mongodb.com/docs/manual/core/transactions/',
    description: 'Two writes in one transaction',
    known: 'supported',
    run: async ({ db, client }) => {
      const cities = await seedCities(db);
      const session = client.startSession();
      try {
        await session.withTransaction(async () => {
          await cities.insertOne({ name: 'Marseille', country: 'FR', population: 870000 }, { session });
          await cities.updateOne({ name: 'Paris' }, { $set: { capital: true } }, { session });
        });
      } finally {
        await session.endSession();
      }
      return { count: await cities.countDocuments(), paris: await cities.findOne({ name: 'Paris' }, { projection: { _id: 0, capital: 1 } }) };
    },
  },
  {
    id: 'transactionAbort',
    category: 'Transactions',
    name: 'Multi-document transaction (rollback)',
    doc: 'https://www.mongodb.com/docs/manual/core/transactions/',
    description: 'Abort a transaction and check nothing was written',
    known: 'supported',
    run: async ({ db, client }) => {
      const cities = await seedCities(db);
      const session = client.startSession();
      session.startTransaction();
      await cities.insertOne({ name: 'Ghost' }, { session });
      await session.abortTransaction();
      await session.endSession();
      return { ghostCount: await cities.countDocuments({ name: 'Ghost' }) };
    },
  },
  {
    id: 'collectionLifecycle',
    category: 'Collections',
    name: 'createCollection, drop and listDatabases',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.createCollection/',
    description: 'Create then drop a collection, list the databases you can see',
    known: 'supported',
    run: async ({ db, client }) => {
      await db.collection('scratch').drop().catch(() => null);
      await db.createCollection('scratch');
      const created = (await db.listCollections({ name: 'scratch' }).toArray()).length === 1;
      const dropped = await db.collection('scratch').drop();
      const { databases } = await client.db('admin').command({ listDatabases: 1, nameOnly: true });
      return { created, dropped, databases: databases.map((d) => d.name).filter((name) => name === db.databaseName) };
    },
  },
  {
    id: 'validation',
    category: 'Collections',
    name: 'JSON schema validation',
    doc: 'https://www.mongodb.com/docs/manual/core/schema-validation/',
    description: 'A document missing a required field is rejected',
    known: 'supported',
    run: async ({ db }) => {
      await db.collection('products').drop().catch(() => null);
      await db.createCollection('products', { validator: { $jsonSchema: { bsonType: 'object', required: ['sku'] } } });
      try {
        await db.collection('products').insertOne({ name: 'no sku' });
        return { rejected: false };
      } catch (error) {
        return { rejected: true, message: error.message };
      }
    },
  },
  {
    id: 'rename',
    category: 'Collections',
    name: 'renameCollection and listCollections',
    doc: 'https://www.mongodb.com/docs/manual/reference/method/db.collection.renameCollection/',
    description: 'Rename a collection and list the database',
    known: 'supported',
    run: async ({ db }) => {
      await seedCities(db);
      await db.collection('towns').drop().catch(() => null);
      await db.collection('cities').rename('towns');
      return (await db.listCollections().toArray()).map((collection) => collection.name).sort();
    },
  },
  {
    id: 'capped',
    category: 'Collections',
    name: 'Capped collection',
    doc: 'https://www.mongodb.com/docs/manual/core/capped-collections/',
    description: 'Fixed-size collection with insertion-order retention',
    known: 'unsupported',
    note: 'DocumentDB 1.2 still answers "Capped collections not supported yet", and rejects convertToCapped. Use a TTL index or a size-bound application logic instead.',
    run: async ({ db }) => {
      await db.collection('log').drop().catch(() => null);
      await db.createCollection('log', { capped: true, size: 4096 });
      return { created: true };
    },
  },
  {
    id: 'collation',
    category: 'Collections',
    name: 'Collation on find',
    doc: 'https://www.mongodb.com/docs/manual/reference/collation/',
    description: 'Locale-aware sorting and comparison',
    known: 'unsupported',
    note: 'DocumentDB 1.2 implements collation on find, count, distinct, findAndModify, updates and $group, but behind documentdb_core.enableCollation, off by default. Until the add-on turns it on, sort in the application or normalise the field you compare.',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities.find({}).collation({ locale: 'fr', strength: 1 }).sort({ name: 1 }).project({ _id: 0, name: 1 }).toArray();
    },
  },
  {
    id: 'changeStream',
    category: 'Collections',
    name: 'Change streams',
    doc: 'https://www.mongodb.com/docs/manual/changeStreams/',
    description: 'Subscribe to real-time changes with watch()',
    known: 'unsupported',
    note: 'Still rejected in DocumentDB 1.2 ("Stage $changeStream is not supported yet"): the open source extension doesn\'t ship the change stream backend. Poll the collection or publish events from your application instead.',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      const stream = cities.watch();
      try {
        await cities.insertOne({ name: 'Trigger' });
        return await stream.tryNext();
      } finally {
        await stream.close();
      }
    },
  },
  {
    id: 'text',
    category: 'Search',
    name: 'Text index and $text',
    doc: 'https://www.mongodb.com/docs/manual/core/indexes/index-types/index-text/',
    description: 'Full-text search on article bodies',
    known: 'partial',
    note: 'The text index is created and $text runs, but results and scoring can differ from MongoDB. Check them against your own data.',
    run: async ({ db }) => {
      const articles = db.collection('articles');
      await articles.deleteMany({});
      await articles.dropIndexes();
      await articles.insertMany([{ body: 'PostgreSQL stores the documents' }, { body: 'The gateway speaks the MongoDB protocol' }]);
      await articles.createIndex({ body: 'text' });
      return articles.find({ $text: { $search: 'documents' } }).project({ _id: 0, body: 1 }).toArray();
    },
  },
  {
    id: 'regex',
    category: 'Search',
    name: '$regex',
    doc: 'https://www.mongodb.com/docs/manual/reference/operator/query/regex/',
    description: 'Cities whose name starts with N or P',
    known: 'supported',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities.find({ name: { $regex: '^[np]', $options: 'i' } }).project({ _id: 0, name: 1 }).toArray();
    },
  },
  {
    id: 'vector',
    category: 'Search',
    name: 'Vector search (HNSW)',
    doc: 'https://documentdb.io/docs/reference/',
    description: 'Nearest neighbours with a cosmosSearch index and $search',
    known: 'supported',
    note: 'Create the index with the raw createIndexes command, the driver helper doesn\'t forward cosmosSearchOptions.',
    run: async ({ db }) => {
      const items = db.collection('items');
      await items.drop().catch(() => null);
      await items.insertMany([{ name: 'red', v: [1, 0, 0] }, { name: 'green', v: [0, 1, 0] }, { name: 'orange', v: [0.9, 0.3, 0] }]);
      await db.command({ createIndexes: 'items', indexes: [{ name: 'v_hnsw', key: { v: 'cosmosSearch' }, cosmosSearchOptions: { kind: 'vector-hnsw', similarity: 'COS', dimensions: 3, m: 16, efConstruction: 64 } }] });
      return items.aggregate([{ $search: { cosmosSearch: { vector: [1, 0.1, 0], path: 'v', k: 2 } } }, { $project: { _id: 0, name: 1, score: { $meta: 'searchScore' } } }]).toArray();
    },
  },
  {
    id: 'gridfs',
    category: 'Search',
    name: 'GridFS',
    doc: 'https://www.mongodb.com/docs/manual/core/gridfs/',
    description: 'Store a file in chunks and read it back',
    known: 'supported',
    run: async ({ db, GridFSBucket }) => {
      const bucket = new GridFSBucket(db);
      for (const file of await bucket.find().toArray()) await bucket.delete(file._id);
      await new Promise((resolve, reject) => {
        const upload = bucket.openUploadStream('hello.txt');
        upload.on('finish', resolve);
        upload.on('error', reject);
        upload.end('Hello from GridFS on PostgreSQL');
      });
      const [file] = await bucket.find({ filename: 'hello.txt' }).toArray();
      const chunks = [];
      for await (const chunk of bucket.openDownloadStream(file._id)) chunks.push(chunk);
      return { filename: file.filename, length: file.length, content: Buffer.concat(chunks).toString() };
    },
  },
  {
    id: 'explain',
    category: 'Administration',
    name: 'explain',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/explain/',
    description: 'Query plan of a filtered find',
    known: 'supported',
    since: '1.2',
    note: 'The gateway answers explain for find, aggregate, count and distinct. The plan describes the PostgreSQL execution, not a MongoDB winningPlan: tools that parse stages such as IXSCAN won\'t recognise it.',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      return cities.find({ country: 'FR' }).explain();
    },
  },
  {
    id: 'serverStatus',
    category: 'Administration',
    name: 'serverStatus',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/serverStatus/',
    description: 'Server metrics command used by monitoring tools',
    known: 'partial',
    since: '1.2',
    note: 'The gateway now builds a serverStatus document (connections, opcounters, uptime…) so monitoring tools and drivers stop failing, but several sections hold fixed values. Rely on the Clever Cloud add-on dashboard for real metrics.',
    run: async ({ db }) => {
      const status = await db.command({ serverStatus: 1 });
      return { version: status.version, uptime: status.uptime, connections: status.connections, opcounters: status.opcounters, sections: Object.keys(status).sort() };
    },
  },
  {
    id: 'dbStats',
    category: 'Administration',
    name: 'dbStats and collStats',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/dbStats/',
    description: 'Storage statistics of the sandbox',
    known: 'supported',
    run: async ({ db }) => {
      await seedCities(db);
      const stats = await db.command({ dbStats: 1 });
      const coll = await db.command({ collStats: 'cities' });
      return { collections: stats.collections, dataSize: stats.dataSize, cities: { count: coll.count, size: coll.size } };
    },
  },
  {
    id: 'connectionStatus',
    category: 'Administration',
    name: 'connectionStatus',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/connectionStatus/',
    description: 'Authenticated user and its roles',
    known: 'supported',
    since: '1.1',
    run: async ({ db }) => (await db.command({ connectionStatus: 1 })).authInfo,
  },
  {
    id: 'compact',
    category: 'Administration',
    name: 'compact',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/compact/',
    description: 'Reclaim the space left by deleted documents',
    known: 'supported',
    since: '1.0',
    note: 'Runs a PostgreSQL VACUUM on the collection. Since DocumentDB 1.0, bytesFreed is the measured reduction of the on-disk size.',
    run: async ({ db }) => {
      const cities = await seedCities(db);
      await cities.deleteMany({ country: 'FR' });
      return db.command({ compact: 'cities' });
    },
  },
  {
    id: 'createUser',
    category: 'Administration',
    name: 'createUser',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/createUser/',
    description: 'Create an additional database user',
    known: 'unsupported',
    note: 'DocumentDB 1.2 implements native users (createUser, updateUser, dropUser, usersInfo) with the readAnyDatabase, readWriteAnyDatabase and clusterAdmin roles, but only when native authentication and user management are enabled and the caller is an administrative user. The add-on comes with a single user managed by Clever Cloud: ask support for additional access needs.',
    run: async ({ db, client }) => {
      // A unique name per sandbox, dropped right away if the gateway accepts the command
      const user = `reader_${db.databaseName.replace(/^sandbox_/, '')}`;
      const admin = client.db('admin');
      await admin.command({ createUser: user, pwd: crypto.randomUUID(), roles: [{ role: 'readAnyDatabase', db: 'admin' }] });
      await admin.command({ dropUser: user });
      return { created: user, dropped: true };
    },
  },
  {
    id: 'replSet',
    category: 'Administration',
    name: 'replSetGetStatus',
    doc: 'https://www.mongodb.com/docs/manual/reference/command/replSetGetStatus/',
    description: 'Replica set status: the endpoint is a single node',
    known: 'unsupported',
    note: 'Still a CommandNotSupported in DocumentDB 1.2. There is no replica set or sharding: the endpoint runs on one dedicated PostgreSQL server. Don\'t set replicaSet in your connection string.',
    run: async ({ client }) => client.db('admin').command({ replSetGetStatus: 1 }),
  },
];

export const runFeature = async (feature, context) => {
  const started = performance.now();
  try {
    const result = await Promise.race([feature.run(context), later(15000).then(() => { throw new Error('timeout after 15 s'); })]);
    return { status: 'supported', durationMs: Math.round(performance.now() - started), result };
  } catch (error) {
    return { status: 'unsupported', durationMs: Math.round(performance.now() - started), error: error.message, code: error.codeName ?? error.code };
  }
};
