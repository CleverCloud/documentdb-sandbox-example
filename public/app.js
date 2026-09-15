const catalog = document.getElementById('catalog');
const summary = document.getElementById('summary');
const queryForm = document.getElementById('query-form');
const statementInput = document.getElementById('statement');
const queryOutput = document.getElementById('query-output');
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
  } catch (error) {
    status.live[id] = 'unsupported';
    setChip(id, 'unsupported');
    result.textContent = error.message;
  } finally {
    button.disabled = false;
    updateSummary();
  }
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
        const desc = document.createElement('div');
        desc.className = 'desc';
        desc.textContent = feature.description;
        text.append(heading, desc);
        if (feature.note) {
          const note = document.createElement('div');
          note.className = `note ${feature.known === 'unsupported' ? 'ko' : ''}`;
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
  document.getElementById('engine').textContent = `DocumentDB ${info.engine ?? '?'}`;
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
};

queryForm.addEventListener('submit', (event) => { event.preventDefault(); runQuery(); });
statementInput.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); runQuery(); } });
for (const example of document.querySelectorAll('.example')) {
  example.addEventListener('click', () => { statementInput.value = example.textContent; statementInput.focus(); });
}

api('/api/features').then(renderCatalog);
refreshInfo();
