# DocumentDB sandbox

An interactive playground for the DocumentDB option of Clever Cloud PostgreSQL add-ons. It runs real MongoDB operations through the official `mongodb` driver against the add-on and shows what the gateway answers, so you can check the compatibility level before moving an application.

Every visitor gets a private sandbox database, named after a cookie. The page offers:

- **A feature catalog**: CRUD, aggregation stages, indexes, transactions, collection options, search and administration commands. Each entry runs live, displays the result or the error, and carries the status observed on Clever Cloud with a note on known incompatibilities and workarounds
- **Known statuses for DocumentDB 1.2**: the catalog describes the `v1.2-0` release. Entries added or changed since 1.0 carry a *new in 1.x* badge, and the header flags an endpoint that reports another engine version
- **Free queries**: a console accepting mongosh-like statements such as `db.cities.find({ population: { $gt: 100000 } }).sort({ population: -1 }).limit(3)` or `db.runCommand({ listCommands: 1 })`, with `ObjectId()`, `ISODate()` and regex literals
- **Reset my environment**: drops the sandbox database. Sandboxes unused for 24 hours are dropped automatically

## Deploy on Clever Cloud

Install [Clever Tools](https://www.clever.cloud/developers/doc/cli/), then create a Node.js application and a PostgreSQL add-on with the DocumentDB option:

```bash
git clone https://github.com/CleverCloud/sandbox-documentdb
cd sandbox-documentdb
clever create -t node sandbox-documentdb
clever addon create postgresql-addon sandbox-documentdb --plan xxs_sml --addon-version 18 --option documentdb=true --link sandbox-documentdb
clever deploy
clever open
```

The DocumentDB endpoint appears in the add-on environment a few seconds after its creation. If the first deployment starts before `DOCUMENTDB_ADDON_URI` is available, restart the application with `clever restart`.

## Run locally

From the directory linked to the application, load its environment variables in your shell, then start the server:

```bash
eval "$(clever env -F shell)"
npm install
npm start
```

The sandbox is available on <http://localhost:8080>.

## Free query syntax

Statements start with `db.` and accept one collection method, optionally chained with cursor methods:

```javascript
db.getCollectionNames()
db.runCommand({ ping: 1 })
db.createCollection('log', { capped: true, size: 1024 })
db.cities.insertMany([{ name: 'Nantes', population: 320000 }, { name: 'Paris', population: 2100000 }])
db.cities.find({ name: /^N/ }).project({ _id: 0 }).sort({ name: 1 }).limit(5)
db.cities.aggregate([{ $group: { _id: null, total: { $sum: '$population' } } }])
db.cities.findOne({ _id: ObjectId('6aa973e3bd28dcfaa2c83f9b') })
db.cities.watch()
```

Collection methods: `aggregate`, `bulkWrite`, `countDocuments`, `createIndex`, `createIndexes`, `deleteMany`, `deleteOne`, `distinct`, `drop`, `dropIndex`, `dropIndexes`, `estimatedDocumentCount`, `find`, `findOne`, `findOneAndDelete`, `findOneAndReplace`, `findOneAndUpdate`, `indexes`, `insertMany`, `insertOne`, `rename`, `replaceOne`, `updateMany`, `updateOne`, `watch`. Cursor methods: `sort`, `limit`, `skip`, `project`.

## Cluster view (pgpool-II)

When the gateway reaches PostgreSQL through pgpool-II (a leader and followers, reads load balanced), the page shows a **Cluster routing** panel: the nodes seen by pgpool with their role, status and replication state, an animated feed of every statement pgpool routed with the node that served it, and, under each feature run or free query, the list of statements it caused on each node.

The panel appears only when these variables are set and pgpool has a replica (more than one backend), so the sandbox behaves as before on an add-on or on a single node:

- `CLUSTER_PGPOOL_URL`: a PostgreSQL URL to pgpool, used for `SHOW pool_nodes` (e.g. `postgres://postgres@127.0.0.1:9999/postgres`)
- `CLUSTER_PGPOOL_LOG`: optional, path of the pgpool log with `log_per_node_statement = on`, tailed for the routing feed. It can also be an `http(s)://` URL streaming that log, with credentials in the URL sent as Basic auth

With the gateway deployed as a separate application (`documentdb-gateway-pgpool` image with `DOCUMENTDB_CLUSTER_VIEW=true`), reach it through the network group:

```
DOCUMENTDB_ADDON_URI=mongodb://<user>:<password>@<gateway-host>:27017/?tls=true&tlsAllowInvalidCertificates=true&directConnection=true
CLUSTER_PGPOOL_URL=postgres://<user>:<password>@<gateway-host>:9999/<database>
CLUSTER_PGPOOL_LOG=http://<user>:<password>@<gateway-host>:9990/cgi-bin/routing
```

Statements are timestamped by pgpool and compared with the sandbox clock, so both applications need synchronised clocks in the same time zone.

Statements are attributed to a feature by time window: with several visitors at once, their statements can mix.

## Connection details

The DocumentDB endpoint only accepts TLS connections and presents a certificate signed by Clever Cloud for the add-on host. The server therefore connects with `tls: true` and `tlsAllowInvalidCertificates: true`, the equivalent of `?tls=true&tlsAllowInvalidCertificates=true` at the end of the connection string.

## Licence

MIT
