const catalog = document.getElementById('catalog');
const summary = document.getElementById('summary');
const queryForm = document.getElementById('query-form');
const statementInput = document.getElementById('statement');
const queryOutput = document.getElementById('query-output');
const queryRouting = document.getElementById('query-routing');
const runAllButton = document.getElementById('run-all');
const resetButton = document.getElementById('reset-env');

const api = async (path, options = {}) => {
  const response = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
};

const pretty = (value) => JSON.stringify(value, null, 2);
const status = { known: {}, live: {} };
const catalogInfo = { reference: null };

const setChip = (id, state, label) => {
  const chip = document.querySelector(`[data-feature="${id}"] .chip`);
  chip.className = `chip ${state}`;
  chip.textContent = label ?? state;
};

const updateSummary = () => {
  const values = Object.values(status.live);
  if (!values.length) { summary.textContent = ''; return; }
  const count = (state) => values.filter((v) => v === state).length;
  summary.textContent = `${values.length} run · ${count('supported')} supported · ${count('partial')} partial · ${count('unsupported')} unsupported`;
};

const runFeature = async (id) => {
  const row = document.querySelector(`[data-feature="${id}"]`);
  const button = row.querySelector('button');
  const result = row.querySelector('.result');
  button.disabled = true;
  setChip(id, 'running', 'running…');
  try {
    const outcome = await api(`/api/features/${id}/run`, { method: 'POST' });
    // A feature flagged partial stays partial even when the call succeeds
    const state = outcome.status === 'supported' && status.known[id] === 'partial' ? 'partial' : outcome.status;
    status.live[id] = state;
    setChip(id, state);
    const pre = document.createElement('pre');
    pre.className = outcome.status === 'unsupported' ? 'error' : '';
    pre.textContent = outcome.status === 'unsupported' ? `${outcome.code ? `[${outcome.code}] ` : ''}${outcome.error}` : pretty(outcome.result);
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${outcome.durationMs} ms`;
    result.replaceChildren(pre, meta);
    if (outcome.routed) result.append(renderRouted(outcome.routed));
  } catch (error) {
    status.live[id] = 'unsupported';
    setChip(id, 'unsupported');
    result.textContent = error.message;
  } finally {
    button.disabled = false;
    updateSummary();
  }
};

// Leader/follower view, shown only when the server runs behind pgpool
const clusterPanel = document.getElementById('cluster');
const clusterNodes = document.getElementById('cluster-nodes');
const clusterFeed = document.getElementById('cluster-feed');
const showSystem = document.getElementById('show-system');
const cluster = { since: 0, roles: {}, served: {} };
const SVG_NS = 'http://www.w3.org/2000/svg';

const nodeClass = (id) => (cluster.roles[id] === 'primary' ? 'leader' : 'follower');
const nodeLabel = (id) => (cluster.roles[id] === 'primary' ? 'leader' : cluster.roles[id] === 'standby' ? 'follower' : `node ${id}`);

const renderRouted = (routed) => {
  const line = document.createElement('div');
  line.className = 'routed';
  if (!routed?.length) {
    line.textContent = 'no statement routed';
    return line;
  }
  const counts = new Map();
  for (const { node, op } of routed) counts.set(`${node}|${op}`, (counts.get(`${node}|${op}`) ?? 0) + 1);
  for (const [key, count] of counts) {
    const [node, op] = key.split('|');
    const chip = document.createElement('span');
    chip.className = nodeClass(node);
    chip.textContent = `${nodeLabel(node)}: ${op}${count > 1 ? ` ×${count}` : ''}`;
    line.append(chip);
  }
  return line;
};

const renderNodes = (nodes) => {
  clusterNodes.replaceChildren(...nodes.map((node) => {
    cluster.roles[node.id] = node.role;
    const card = document.createElement('div');
    card.className = `node ${node.status === 'up' ? '' : 'down'}`;
    card.id = `node-${node.id}`;
    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('strong');
    title.textContent = node.role === 'primary' ? 'Leader' : node.role === 'standby' ? 'Follower' : node.role;
    const badge = document.createElement('span');
    badge.className = `badge ${node.status === 'up' ? 'up' : 'down'}`;
    badge.textContent = node.status;
    head.append(title, badge);
    const host = document.createElement('div');
    host.className = 'host';
    host.textContent = `${node.role} · ${node.host}:${node.port}`;
    const stats = document.createElement('div');
    stats.className = 'stats';
    const stat = (label, value) => {
      const item = document.createElement('span');
      const strong = document.createElement('b');
      strong.textContent = value;
      item.append(`${label} `, strong);
      return item;
    };
    stats.append(stat('served', cluster.served[node.id] ?? 0), stat('read weight', node.weight));
    if (node.role === 'standby') {
      stats.append(stat('replication', [node.replicationState, node.syncState].filter(Boolean).join(' / ') || '?'));
      stats.append(stat('delay', node.replicationDelay ?? '?'));
    }
    card.append(head, host, stats);
    return card;
  }));
};

const animateRoute = (event) => {
  const path = document.getElementById(`link-${event.node}`);
  if (path) {
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('r', '3');
    dot.setAttribute('class', nodeClass(event.node));
    const motion = document.createElementNS(SVG_NS, 'animateMotion');
    motion.setAttribute('dur', '0.6s');
    motion.setAttribute('fill', 'freeze');
    const mpath = document.createElementNS(SVG_NS, 'mpath');
    mpath.setAttribute('href', `#${path.id}`);
    motion.append(mpath);
    dot.append(motion);
    path.parentNode.append(dot);
    motion.beginElement();
    setTimeout(() => dot.remove(), 700);
  }
  const card = document.getElementById(`node-${event.node}`);
  if (card) {
    card.classList.add(`flash-${nodeClass(event.node)}`);
    setTimeout(() => card.classList.remove(`flash-${nodeClass(event.node)}`), 400);
  }
};

const addToFeed = (event) => {
  const item = document.createElement('li');
  if (event.system) item.className = 'system';
  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = new Date(event.at).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 });
  const route = document.createElement('span');
  route.className = `route ${nodeClass(event.node)}`;
  route.textContent = `→ ${nodeLabel(event.node)}`;
  const op = document.createElement('span');
  op.textContent = event.op;
  const app = document.createElement('span');
  app.className = 'app';
  app.textContent = event.application.replace(/^DocumentDBGateway-/, '');
  item.append(time, route, op, app);
  clusterFeed.prepend(item);
  while (clusterFeed.children.length > 60) clusterFeed.lastChild.remove();
};

const refreshCluster = async () => {
  const state = await api(`/api/cluster?since=${cluster.since}`);
  clusterPanel.hidden = !state.enabled;
  if (!state.enabled) return false;
  const visible = state.events.filter((e) => showSystem.checked || !e.system);
  for (const event of visible) cluster.served[event.node] = (cluster.served[event.node] ?? 0) + 1;
  renderNodes(state.nodes);
  // A burst (run all) would flood the drawing: animate the latest ones only
  visible.slice(-12).forEach((event, i) => setTimeout(() => animateRoute(event), i * 60));
  for (const event of visible.slice(-60)) addToFeed(event);
  cluster.since = state.seq;
  return true;
};

// Without a replica the panel stays hidden, and shows up if one is added later
const pollCluster = async () => {
  let active = false;
  try {
    active = await refreshCluster();
  } catch (error) {
    console.warn('cluster view', error.message);
  }
  setTimeout(pollCluster, active ? 1000 : 15000);
};

const renderCatalog = ({ categories, features }) => {
  catalog.replaceChildren(
    ...categories.map((category) => {
      const section = document.createElement('div');
      section.className = 'category';
      const title = document.createElement('h3');
      title.textContent = category;
      section.append(title);
      for (const feature of features.filter((f) => f.category === category)) {
        status.known[feature.id] = feature.known;
        const row = document.createElement('div');
        row.className = 'feature';
        row.dataset.feature = feature.id;

        const chip = document.createElement('span');
        chip.className = `chip ${feature.known ?? 'untested'}`;
        chip.textContent = feature.known ? `known: ${feature.known}` : 'not run yet';

        const text = document.createElement('div');
        const heading = document.createElement('div');
        heading.className = 'title';
        const link = document.createElement('a');
        link.href = feature.doc;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = feature.name;
        heading.append(link);
        if (feature.since) {
          const since = document.createElement('span');
          since.className = 'since';
          since.textContent = `new in ${feature.since}`;
          since.title = `Added or changed in DocumentDB ${feature.since}`;
          heading.append(' ', since);
        }
        const desc = document.createElement('div');
        desc.className = 'desc';
        desc.textContent = feature.description;
        text.append(heading, desc);
        if (feature.note) {
          const note = document.createElement('div');
          note.className = `note ${feature.known === 'unsupported' ? 'ko' : feature.known === 'partial' ? 'warn' : ''}`;
          note.textContent = feature.note;
          text.append(note);
        }

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ghost';
        button.textContent = 'Run';
        button.addEventListener('click', () => runFeature(feature.id));

        const result = document.createElement('div');
        result.className = 'result';

        row.append(chip, text, button, result);
        section.append(row);
      }
      return section;
    }),
  );
};

const refreshInfo = async () => {
  const info = await api('/api/info');
  document.getElementById('database').textContent = info.database;
  document.getElementById('server').textContent = `MongoDB ${info.serverVersion} · wire ${info.wireVersion}`;
  const engine = document.getElementById('engine');
  engine.textContent = `DocumentDB ${info.engine ?? '?'}`;
  // The known statuses describe one release: flag an endpoint running another one
  const reference = catalogInfo.reference;
  const matches = !reference || !info.engine || info.engine === reference || info.engine.startsWith(`${reference}-`) || info.engine.startsWith(`${reference}.`);
  engine.classList.toggle('mismatch', !matches);
  engine.title = matches ? '' : `Known statuses describe DocumentDB ${reference}: run the features to see what this endpoint answers`;
};

runAllButton.addEventListener('click', async () => {
  runAllButton.disabled = true;
  try {
    for (const row of catalog.querySelectorAll('[data-feature]')) await runFeature(row.dataset.feature);
  } finally {
    runAllButton.disabled = false;
  }
});

resetButton.addEventListener('click', async () => {
  if (!confirm('Drop every collection of your sandbox database?')) return;
  resetButton.disabled = true;
  try {
    await api('/api/reset', { method: 'POST' });
    status.live = {};
    updateSummary();
    for (const row of catalog.querySelectorAll('[data-feature]')) {
      const id = row.dataset.feature;
      const known = status.known[id];
      setChip(id, known ?? 'untested', known ? `known: ${known}` : 'not run yet');
      row.querySelector('.result').replaceChildren();
    }
    queryOutput.hidden = true;
    await refreshInfo();
  } finally {
    resetButton.disabled = false;
  }
});

const runQuery = async () => {
  const statement = statementInput.value.trim();
  if (!statement) return;
  queryOutput.hidden = false;
  queryOutput.className = 'output';
  queryOutput.textContent = 'running…';
  const outcome = await api('/api/query', { method: 'POST', body: JSON.stringify({ statement }) });
  queryOutput.className = outcome.ok ? 'output' : 'output error';
  queryOutput.textContent = outcome.ok
    ? `${pretty(outcome.result)}\n\n// ${outcome.durationMs} ms`
    : `${outcome.code ? `[${outcome.code}] ` : ''}${outcome.error}\n\n// ${outcome.durationMs} ms`;
  queryRouting.replaceChildren(...(outcome.routed ? [renderRouted(outcome.routed)] : []));
};

queryForm.addEventListener('submit', (event) => { event.preventDefault(); runQuery(); });
statementInput.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); runQuery(); } });
for (const example of document.querySelectorAll('.example')) {
  example.addEventListener('click', () => { statementInput.value = example.textContent; statementInput.focus(); });
}

api('/api/features').then((data) => {
  catalogInfo.reference = data.reference;
  document.getElementById('reference').textContent = data.reference ? `known statuses: DocumentDB ${data.reference}` : '';
  renderCatalog(data);
  return refreshInfo();
});
pollCluster();
