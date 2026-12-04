// Optional cluster view for a gateway running behind pgpool-II (leader/follower routing).
// Configured by CLUSTER_PGPOOL_URL, and shown only while pgpool has a replica (more than
// one backend); routing events come from the pgpool log (log_per_node_statement = on)
// given by CLUSTER_PGPOOL_LOG: a file path, or tcp://host:port when pgpool runs in
// another container that streams its log lines over TCP.
import fs from 'node:fs';
import net from 'node:net';

const pgpoolUrl = process.env.CLUSTER_PGPOOL_URL;
const logPath = process.env.CLUSTER_PGPOOL_LOG;
const configured = Boolean(pgpoolUrl);

const MAX_EVENTS = 1000;
const events = [];
let seq = 0;
let pool;
let replicated = false;

// [pgpool] 2026-09-30 14:35:23.998: DocumentDBGateway-Data pid 83: LOG:  DB node id: 0 backend pid: 91 statement: Execute: SELECT …
const LINE = /^\[pgpool\] (\S+ \S+): (\S*) pid \d+: LOG: +DB node id: (\d+) backend pid: \d+ statement: (.*)$/;
const PROTOCOL_STEPS = /^(Parse|Bind|Describe|D message|C message|S message|H message|Close)\b/;

const operation = (sql) => {
  const fn = sql.match(/documentdb_(?:api|core)(?:_internal|_catalog)?\.(\w+)/);
  if (fn) return fn[1];
  const keyword = sql.match(/^\s*(START TRANSACTION|BEGIN|COMMIT|ROLLBACK|SET|SHOW|SELECT|WITH|CALL)\b/i);
  return keyword ? keyword[1].toUpperCase() : sql.slice(0, 40);
};

const parse = (line) => {
  const match = line.match(LINE);
  if (!match) return null;
  const [, timestamp, application, node, statement] = match;
  if (PROTOCOL_STEPS.test(statement)) return null;
  const sql = statement.replace(/^Execute: /, '');
  return {
    // pgpool prints local time without zone, like Date parses it
    at: new Date(timestamp.replace(' ', 'T')).getTime(),
    node: Number(node),
    application,
    system: /SystemRequests|PreAuthRequests/.test(application),
    op: operation(sql),
  };
};

const record = (line) => {
  const event = parse(line);
  if (!event) return;
  events.push({ seq: ++seq, ...event });
  if (events.length > MAX_EVENTS) events.shift();
};

// Lines sent by a TCP log stream (for example socat + tail -F), reconnecting when it drops
const streamLog = (url) => {
  const { hostname, port } = new URL(url);
  const connect = () => {
    let partial = '';
    const socket = net.connect({ host: hostname, port: Number(port) });
    socket.setEncoding('utf8');
    socket.setKeepAlive(true, 30_000);
    socket.on('data', (chunk) => {
      const lines = (partial + chunk).split('\n');
      partial = lines.pop();
      lines.forEach(record);
    });
    socket.on('error', (error) => console.error('cluster view: log stream', error.message));
    socket.on('close', () => setTimeout(connect, 2000));
  };
  connect();
};

const tailLog = () => {
  let offset = 0;
  let partial = '';
  const read = () => {
    fs.stat(logPath, (error, stats) => {
      if (error) return;
      if (stats.size < offset) offset = 0; // truncated or rotated
      if (stats.size === offset) return;
      const stream = fs.createReadStream(logPath, { start: offset, end: stats.size - 1, encoding: 'utf8' });
      offset = stats.size;
      stream.on('data', (chunk) => {
        const lines = (partial + chunk).split('\n');
        partial = lines.pop();
        lines.forEach(record);
      });
    });
  };
  // Start at the end of the log: history before the app started is not shown
  fs.stat(logPath, (error, stats) => { if (!error) offset = stats.size; });
  setInterval(read, 100);
};

export const init = async () => {
  if (!configured) return;
  const { default: pg } = await import('pg');
  pool = new pg.Pool({ connectionString: pgpoolUrl, max: 2, application_name: 'sandbox-cluster-view' });
  if (logPath?.startsWith('tcp://')) streamLog(logPath);
  else if (logPath) tailLog();
};

const nodes = async () => {
  const { rows } = await pool.query('SHOW pool_nodes');
  return rows.map((r) => ({
    id: Number(r.node_id),
    host: r.hostname,
    port: Number(r.port),
    status: r.status,
    role: r.role,
    weight: Number(r.lb_weight),
    loadBalanceNode: r.load_balance_node === 'true',
    selectCount: Number(r.select_cnt),
    replicationDelay: r.replication_delay,
    replicationState: r.replication_state,
    syncState: r.replication_sync_state,
  }));
};

// Without a replica (or when pgpool does not answer) there is no routing to show
export const snapshot = async (since = 0) => {
  if (!configured) return { enabled: false };
  let current;
  try {
    current = await nodes();
  } catch (error) {
    console.error('cluster view: pgpool unreachable', error.message);
    replicated = false;
    return { enabled: false };
  }
  replicated = current.length > 1;
  if (!replicated) return { enabled: false };
  return {
    enabled: true,
    routing: Boolean(logPath),
    nodes: current,
    seq,
    events: events.filter((e) => e.seq > since),
  };
};

// Runs fn and returns the statements pgpool routed while it ran. The attribution is
// by time window: with several visitors at once, their statements can mix.
export const traced = async (fn) => {
  if (!replicated || !logPath) return { value: await fn() };
  const start = Date.now();
  const value = await fn();
  const end = Date.now();
  await new Promise((resolve) => setTimeout(resolve, 250)); // let the tail catch up
  const routed = events.filter((e) => !e.system && e.at >= start && e.at <= end + 5).map(({ node, op }) => ({ node, op }));
  return { value, routed };
};
