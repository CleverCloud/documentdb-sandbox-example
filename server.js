import crypto from 'node:crypto';
import express from 'express';
import { GridFSBucket, MongoClient } from 'mongodb';
import * as cluster from './cluster.js';
import { categories, features, runFeature } from './features.js';
import { runStatement, serialize } from './query.js';

const uri = process.env.DOCUMENTDB_ADDON_URI;
if (!uri) {
  console.error('DOCUMENTDB_ADDON_URI is not set: link a PostgreSQL add-on created with --option documentdb=true');
  process.exit(1);
}

// The DocumentDB endpoint only accepts TLS connections and ships a self-signed certificate
const client = new MongoClient(uri, { tls: true, tlsAllowInvalidCertificates: true });
await client.connect();
await cluster.init();

const SANDBOX_COOKIE = 'sandbox';
const SANDBOX_PREFIX = 'sandbox_';
const SANDBOX_TTL_MS = 24 * 60 * 60 * 1000;
const registry = client.db().collection('sandboxes');

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.static('public'));

// Every visitor works in a private database, dropped by the reset button or after 24 hours
app.use(async (req, res, next) => {
  const cookies = Object.fromEntries((req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')));
  let sandbox = cookies[SANDBOX_COOKIE];
  if (!/^[a-f0-9]{12}$/.test(sandbox ?? '')) {
    sandbox = crypto.randomBytes(6).toString('hex');
    res.setHeader('Set-Cookie', `${SANDBOX_COOKIE}=${sandbox}; Path=/; Max-Age=86400; SameSite=Lax; HttpOnly`);
  }
  req.sandbox = sandbox;
  req.db = client.db(SANDBOX_PREFIX + sandbox);
  // The cluster view polls every second: it must not touch the database itself
  if (req.path.startsWith('/api/') && req.path !== '/api/cluster') {
    await registry.updateOne({ _id: sandbox }, { $set: { lastUsed: new Date() } }, { upsert: true });
  }
  next();
});

const context = (req) => ({ db: req.db, client, GridFSBucket });
const json = (res, value, status = 200) => res.status(status).type('application/json').send(serialize(value));

app.get('/api/info', async (req, res) => {
  const hello = await req.db.command({ hello: 1 });
  const { version } = await req.db.command({ buildInfo: 1 });
  json(res, {
    sandbox: req.sandbox,
    database: req.db.databaseName,
    serverVersion: version,
    wireVersion: hello.maxWireVersion,
    engine: hello.internal?.documentdb_versions?.[0],
    collections: (await req.db.listCollections().toArray()).map((c) => c.name).sort(),
  });
});

app.get('/api/features', (req, res) => {
  json(res, {
    categories,
    features: features.map(({ run, ...feature }) => feature),
  });
});

app.post('/api/features/:id/run', async (req, res) => {
  const feature = features.find((f) => f.id === req.params.id);
  if (!feature) return json(res, { error: 'unknown feature' }, 404);
  const { value, routed } = await cluster.traced(() => runFeature(feature, context(req)));
  json(res, { ...value, routed });
});

// Leader/follower view, only when the gateway runs behind pgpool (CLUSTER_PGPOOL_URL)
app.get('/api/cluster', async (req, res) => {
  if (!cluster.enabled) return json(res, { enabled: false });
  json(res, await cluster.snapshot(Number(req.query.since ?? 0)));
});

app.post('/api/query', async (req, res) => {
  const statement = String(req.body?.statement ?? '');
  if (!statement.trim()) return json(res, { error: 'statement is required' }, 400);
  const { value, routed } = await cluster.traced(async () => {
    const started = performance.now();
    try {
      const result = await runStatement(req.db, statement);
      return { ok: true, durationMs: Math.round(performance.now() - started), result };
    } catch (error) {
      return { ok: false, durationMs: Math.round(performance.now() - started), error: error.message, code: error.codeName ?? error.code };
    }
  });
  json(res, { ...value, routed });
});

// Reset drops the visitor's database only
app.post('/api/reset', async (req, res) => {
  await req.db.dropDatabase();
  json(res, { dropped: req.db.databaseName });
});

const sweepSandboxes = async () => {
  const stale = await registry.find({ lastUsed: { $lt: new Date(Date.now() - SANDBOX_TTL_MS) } }).toArray();
  for (const { _id } of stale) {
    await client.db(SANDBOX_PREFIX + _id).dropDatabase();
    await registry.deleteOne({ _id });
  }
  if (stale.length) console.log(`dropped ${stale.length} stale sandbox database(s)`);
};
setInterval(() => sweepSandboxes().catch((error) => console.error('sweep failed', error.message)), 60 * 60 * 1000);

const port = process.env.PORT ?? 8080;
app.listen(port, () => console.log(`DocumentDB sandbox listening on port ${port}`));
