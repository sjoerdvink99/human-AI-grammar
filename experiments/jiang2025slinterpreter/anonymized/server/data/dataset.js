// Demo input data for process 1 of the design.
//   r1_1:  artifact graph    — capability knowledge graph (libraries, capabilities, languages, runtimes)
//   r2_1:  artifact graph    — usage graph: library -serves-> task (known good fits)
//   r3_1*: artifact formal   — a usage code snippet per library
//   r4_1*: artifact language — a prose description per task
//
// Everything here is illustrative demo content, hand-written for this experiment.

export const TASK_CATEGORIES = ['web', 'data', 'ml', 'devops', 'ui'];

// name, language, runtime, capabilities, usage snippet (r3)
const LIBRARIES = [
  ['express', 'javascript', 'node', ['http-server', 'routing', 'middleware'],
    "import express from 'express'\nconst app = express()\napp.get('/health', (req, res) => res.json({ ok: true }))\napp.listen(3000)"],
  ['fastify', 'javascript', 'node', ['http-server', 'routing', 'schema-validation'],
    "import Fastify from 'fastify'\nconst app = Fastify()\napp.get('/health', async () => ({ ok: true }))\nawait app.listen({ port: 3000 })"],
  ['koa', 'javascript', 'node', ['http-server', 'middleware'],
    "const Koa = require('koa')\nconst app = new Koa()\napp.use(async ctx => { ctx.body = 'hi' })\napp.listen(3000)"],
  ['flask', 'python', 'cpython', ['http-server', 'routing', 'templating'],
    "from flask import Flask\napp = Flask(__name__)\n\n@app.route('/health')\ndef health():\n    return {'ok': True}"],
  ['fastapi', 'python', 'cpython', ['http-server', 'routing', 'schema-validation', 'async-io'],
    "from fastapi import FastAPI\napp = FastAPI()\n\n@app.get('/health')\nasync def health():\n    return {'ok': True}"],
  ['django', 'python', 'cpython', ['http-server', 'routing', 'templating', 'orm', 'auth'],
    "from django.http import JsonResponse\n\ndef health(request):\n    return JsonResponse({'ok': True})"],
  ['requests', 'python', 'cpython', ['http-client'],
    "import requests\nr = requests.get('https://example.org/api', timeout=5)\nprint(r.status_code, r.json())"],
  ['axios', 'javascript', 'node', ['http-client'],
    "import axios from 'axios'\nconst { data } = await axios.get('https://example.org/api')\nconsole.log(data)"],
  ['pandas', 'python', 'cpython', ['dataframe', 'csv-io', 'aggregation'],
    "import pandas as pd\ndf = pd.read_csv('sales.csv')\nprint(df.groupby('region')['amount'].sum())"],
  ['polars', 'python', 'cpython', ['dataframe', 'csv-io', 'aggregation', 'parallelism'],
    "import polars as pl\ndf = pl.read_csv('sales.csv')\nprint(df.group_by('region').agg(pl.col('amount').sum()))"],
  ['duckdb', 'python', 'cpython', ['sql-engine', 'csv-io', 'aggregation', 'columnar'],
    "import duckdb\nprint(duckdb.sql(\"select region, sum(amount) from 'sales.csv' group by 1\").df())"],
  ['sqlalchemy', 'python', 'cpython', ['orm', 'sql-engine', 'connection-pool'],
    "from sqlalchemy import create_engine, text\neng = create_engine('postgresql://localhost/app')\nwith eng.connect() as c:\n    print(c.execute(text('select 1')).scalar())"],
  ['prisma', 'javascript', 'node', ['orm', 'schema-validation', 'migrations'],
    "import { PrismaClient } from '@prisma/client'\nconst db = new PrismaClient()\nconst users = await db.user.findMany({ where: { active: true } })"],
  ['numpy', 'python', 'cpython', ['array-math', 'linear-algebra', 'vectorization'],
    "import numpy as np\nA = np.random.randn(500, 500)\nprint(np.linalg.svd(A, compute_uv=False)[:3])"],
  ['scipy', 'python', 'cpython', ['array-math', 'linear-algebra', 'optimization', 'statistics'],
    "from scipy.optimize import minimize\nres = minimize(lambda x: (x[0] - 3) ** 2, x0=[0.0])\nprint(res.x)"],
  ['scikit-learn', 'python', 'cpython', ['supervised-learning', 'model-selection', 'preprocessing', 'statistics'],
    "from sklearn.ensemble import RandomForestClassifier\nclf = RandomForestClassifier().fit(X_train, y_train)\nprint(clf.score(X_test, y_test))"],
  ['xgboost', 'python', 'cpython', ['supervised-learning', 'gradient-boosting', 'model-selection'],
    "import xgboost as xgb\nmodel = xgb.XGBRegressor(n_estimators=400).fit(X, y)\nprint(model.predict(X[:5]))"],
  ['pytorch', 'python', 'cpython', ['autograd', 'neural-network', 'gpu-compute', 'array-math'],
    "import torch\nnet = torch.nn.Linear(16, 1)\nloss = torch.nn.functional.mse_loss(net(x), y)\nloss.backward()"],
  ['jax', 'python', 'cpython', ['autograd', 'gpu-compute', 'vectorization', 'array-math'],
    "import jax, jax.numpy as jnp\ngrad_f = jax.grad(lambda w: jnp.sum(w ** 2))\nprint(grad_f(jnp.ones(4)))"],
  ['transformers', 'python', 'cpython', ['neural-network', 'tokenization', 'pretrained-models'],
    "from transformers import pipeline\nclf = pipeline('sentiment-analysis')\nprint(clf('this library is pleasant'))"],
  ['spacy', 'python', 'cpython', ['tokenization', 'text-parsing', 'pretrained-models'],
    "import spacy\nnlp = spacy.load('en_core_web_sm')\nprint([(t.text, t.pos_) for t in nlp('parse this sentence')])"],
  ['matplotlib', 'python', 'cpython', ['charting', 'raster-output'],
    "import matplotlib.pyplot as plt\nplt.plot([1, 2, 3], [2, 4, 8])\nplt.savefig('out.png', dpi=150)"],
  ['plotly', 'python', 'cpython', ['charting', 'interactivity', 'web-output'],
    "import plotly.express as px\nfig = px.scatter(df, x='x', y='y', color='group')\nfig.write_html('out.html')"],
  ['d3', 'javascript', 'browser', ['charting', 'interactivity', 'dom-binding', 'web-output'],
    "import * as d3 from 'd3'\nd3.select('svg').selectAll('circle').data(points).join('circle').attr('r', 3)"],
  ['react', 'javascript', 'browser', ['component-model', 'dom-binding', 'state-management'],
    "function Counter() {\n  const [n, setN] = useState(0)\n  return <button onClick={() => setN(n + 1)}>{n}</button>\n}"],
  ['svelte', 'javascript', 'browser', ['component-model', 'dom-binding', 'compiler'],
    "<script>let n = 0</script>\n<button on:click={() => n++}>{n}</button>"],
  ['redux', 'javascript', 'browser', ['state-management', 'immutability'],
    "const store = configureStore({ reducer: { todos: todosReducer } })\nstore.dispatch(addTodo('write notes'))"],
  ['playwright', 'javascript', 'node', ['browser-automation', 'test-runner', 'screenshotting'],
    "const page = await browser.newPage()\nawait page.goto('http://localhost:3000')\nawait expect(page.getByRole('button')).toBeVisible()"],
  ['pytest', 'python', 'cpython', ['test-runner', 'fixtures', 'assertions'],
    "def test_sum():\n    assert sum([1, 2, 3]) == 6"],
  ['vitest', 'javascript', 'node', ['test-runner', 'assertions', 'compiler'],
    "import { test, expect } from 'vitest'\ntest('sum', () => expect(1 + 2).toBe(3))"],
  ['docker-sdk', 'python', 'cpython', ['container-control', 'process-control'],
    "import docker\nclient = docker.from_env()\nprint(client.containers.run('alpine', 'echo hi'))"],
  ['kubernetes-client', 'python', 'cpython', ['container-control', 'cluster-api', 'yaml-io'],
    "from kubernetes import client, config\nconfig.load_kube_config()\nprint(client.CoreV1Api().list_pod_for_all_namespaces().items[0].metadata.name)"],
  ['terraform-cdk', 'javascript', 'node', ['infrastructure-spec', 'yaml-io', 'cluster-api'],
    "const bucket = new S3Bucket(this, 'assets', { bucket: 'my-assets' })\nnew TerraformOutput(this, 'url', { value: bucket.websiteEndpoint })"],
  ['prometheus-client', 'python', 'cpython', ['metrics', 'http-server', 'time-series'],
    "from prometheus_client import Counter, start_http_server\nhits = Counter('hits', 'page hits')\nstart_http_server(9100)"],
  ['opentelemetry', 'python', 'cpython', ['metrics', 'tracing', 'time-series'],
    "tracer = trace.get_tracer(__name__)\nwith tracer.start_as_current_span('handle-request'):\n    do_work()"],
  ['celery', 'python', 'cpython', ['task-queue', 'process-control', 'parallelism'],
    "from celery import Celery\napp = Celery('jobs', broker='redis://localhost')\n\n@app.task\ndef resize(path):\n    ..."],
];

// name, category, description (r4), related capabilities
const TASKS = [
  ['build a json api', 'web', 'Expose application data to clients over HTTP as JSON endpoints, with routing, request validation and sensible status codes, able to serve many concurrent requests.', ['http-server', 'routing', 'schema-validation']],
  ['render server-side pages', 'web', 'Produce complete HTML pages on the server from templates and database content, so that pages are indexable and fast on first load.', ['http-server', 'templating', 'orm']],
  ['call a third-party api', 'web', 'Make outbound HTTP requests to an external service, handle timeouts and retries, and parse the JSON responses into local objects.', ['http-client']],
  ['add user authentication', 'web', 'Let users sign up and log in, store credentials safely, keep sessions, and restrict routes to authorised users.', ['auth', 'middleware', 'http-server']],
  ['clean a messy csv export', 'data', 'Load a large delimited export with inconsistent columns, fix types and missing values, and write a tidy table back out for analysis.', ['dataframe', 'csv-io']],
  ['aggregate sales by region', 'data', 'Group a transactional table by one or more keys and compute sums, means and counts per group, fast enough to iterate interactively.', ['aggregation', 'dataframe', 'sql-engine']],
  ['query a relational database', 'data', 'Connect to a SQL database from application code, run parameterised queries, map rows onto objects and manage the connection pool.', ['sql-engine', 'orm', 'connection-pool']],
  ['analyse columnar files in place', 'data', 'Run analytical SQL directly over parquet or csv files on disk without loading everything into memory or standing up a server.', ['sql-engine', 'columnar', 'csv-io']],
  ['solve a numerical optimisation', 'data', 'Minimise a continuous objective function over a few parameters with gradient-free or gradient-based solvers and inspect convergence.', ['optimization', 'array-math', 'linear-algebra']],
  ['do linear algebra on big arrays', 'data', 'Work with large dense numeric arrays: matrix products, decompositions and elementwise maths, vectorised rather than looped.', ['array-math', 'linear-algebra', 'vectorization']],
  ['train a tabular classifier', 'ml', 'Fit a supervised model on a feature table with labels, tune hyperparameters with cross-validation and report held-out accuracy.', ['supervised-learning', 'model-selection', 'preprocessing']],
  ['train a neural network', 'ml', 'Define a differentiable model, compute gradients automatically, and train it on a GPU over many minibatches.', ['autograd', 'neural-network', 'gpu-compute']],
  ['classify text sentiment', 'ml', 'Decide whether a short piece of text is positive or negative, ideally by reusing a pretrained language model rather than training from scratch.', ['pretrained-models', 'tokenization', 'neural-network']],
  ['extract entities from documents', 'ml', 'Find names, places and other structured mentions in unstructured prose, with tokenisation and part-of-speech information available.', ['text-parsing', 'tokenization', 'pretrained-models']],
  ['forecast a time series', 'ml', 'Predict future values of a metric from its history and related features, with gradient boosting or statistical models, and score the error.', ['gradient-boosting', 'statistics', 'time-series']],
  ['plot a static report figure', 'ui', 'Draw a publication-quality chart with precise control over axes and annotation, and export it as a high-resolution image for a document.', ['charting', 'raster-output']],
  ['build an interactive dashboard', 'ui', 'Present several linked charts in the browser where hovering and selecting in one view filters the others.', ['charting', 'interactivity', 'web-output']],
  ['draw a custom node-link view', 'ui', 'Lay out and draw a bespoke graph visualisation in the browser, binding data to shapes and handling pan, zoom and click directly.', ['dom-binding', 'interactivity', 'charting']],
  ['build a stateful web ui', 'ui', 'Compose a browser interface from reusable components whose rendering follows from application state that many views share.', ['component-model', 'state-management', 'dom-binding']],
  ['test a browser ui end to end', 'devops', 'Drive a real browser through a user journey in continuous integration, assert on what is visible, and capture screenshots when it fails.', ['browser-automation', 'test-runner', 'screenshotting']],
  ['run a unit test suite', 'devops', 'Collect and run many small tests with fixtures and expressive assertions, fast enough to run on every save.', ['test-runner', 'assertions', 'fixtures']],
  ['orchestrate containers', 'devops', 'Start, inspect and stop containers and workloads on a cluster from code, reading and writing the declarative manifests.', ['container-control', 'cluster-api', 'yaml-io']],
  ['declare cloud infrastructure', 'devops', 'Describe cloud resources as code so that they can be reviewed, versioned and applied reproducibly to several environments.', ['infrastructure-spec', 'yaml-io']],
  ['instrument a service with metrics', 'devops', 'Record counters, latencies and traces inside a running service and expose them for scraping and dashboards.', ['metrics', 'tracing', 'time-series']],
  ['run background jobs', 'devops', 'Push slow work out of the request path onto workers, with a queue, retries and some parallelism across processes.', ['task-queue', 'parallelism', 'process-control']],
];

// Known good fits — r2_1, the usage graph.
const USAGE = [
  ['express', 'build a json api'], ['express', 'add user authentication'],
  ['fastify', 'build a json api'],
  ['koa', 'build a json api'], ['koa', 'add user authentication'],
  ['flask', 'build a json api'], ['flask', 'render server-side pages'],
  ['fastapi', 'build a json api'],
  ['django', 'render server-side pages'], ['django', 'add user authentication'], ['django', 'query a relational database'],
  ['requests', 'call a third-party api'],
  ['axios', 'call a third-party api'],
  ['pandas', 'clean a messy csv export'], ['pandas', 'aggregate sales by region'],
  ['polars', 'clean a messy csv export'], ['polars', 'aggregate sales by region'],
  ['duckdb', 'analyse columnar files in place'], ['duckdb', 'aggregate sales by region'],
  ['sqlalchemy', 'query a relational database'],
  ['prisma', 'query a relational database'],
  ['numpy', 'do linear algebra on big arrays'],
  ['scipy', 'solve a numerical optimisation'], ['scipy', 'do linear algebra on big arrays'],
  ['scikit-learn', 'train a tabular classifier'],
  ['xgboost', 'train a tabular classifier'], ['xgboost', 'forecast a time series'],
  ['pytorch', 'train a neural network'],
  ['jax', 'train a neural network'],
  ['transformers', 'classify text sentiment'],
  ['spacy', 'extract entities from documents'],
  ['matplotlib', 'plot a static report figure'],
  ['plotly', 'build an interactive dashboard'],
  ['d3', 'draw a custom node-link view'], ['d3', 'build an interactive dashboard'],
  ['react', 'build a stateful web ui'],
  ['svelte', 'build a stateful web ui'],
  ['redux', 'build a stateful web ui'],
  ['playwright', 'test a browser ui end to end'],
  ['pytest', 'run a unit test suite'],
  ['vitest', 'run a unit test suite'],
  ['docker-sdk', 'orchestrate containers'],
  ['kubernetes-client', 'orchestrate containers'],
  ['terraform-cdk', 'declare cloud infrastructure'],
  ['prometheus-client', 'instrument a service with metrics'],
  ['opentelemetry', 'instrument a service with metrics'],
  ['celery', 'run background jobs'],
];

// capability -> capability affinity edges, giving the graph structure beyond stars
const CAPABILITY_LINKS = [
  ['http-server', 'routing'], ['routing', 'middleware'], ['middleware', 'auth'],
  ['schema-validation', 'routing'], ['templating', 'http-server'],
  ['http-client', 'async-io'], ['async-io', 'http-server'],
  ['dataframe', 'csv-io'], ['dataframe', 'aggregation'], ['aggregation', 'sql-engine'],
  ['sql-engine', 'columnar'], ['sql-engine', 'orm'], ['orm', 'migrations'], ['orm', 'connection-pool'],
  ['array-math', 'linear-algebra'], ['array-math', 'vectorization'], ['linear-algebra', 'optimization'],
  ['optimization', 'supervised-learning'], ['statistics', 'supervised-learning'],
  ['supervised-learning', 'model-selection'], ['supervised-learning', 'gradient-boosting'],
  ['supervised-learning', 'preprocessing'], ['gradient-boosting', 'time-series'],
  ['autograd', 'neural-network'], ['neural-network', 'gpu-compute'], ['gpu-compute', 'vectorization'],
  ['neural-network', 'pretrained-models'], ['pretrained-models', 'tokenization'], ['tokenization', 'text-parsing'],
  ['charting', 'raster-output'], ['charting', 'interactivity'], ['interactivity', 'dom-binding'],
  ['dom-binding', 'component-model'], ['component-model', 'state-management'], ['state-management', 'immutability'],
  ['web-output', 'charting'], ['web-output', 'dom-binding'],
  ['browser-automation', 'screenshotting'], ['browser-automation', 'test-runner'],
  ['test-runner', 'assertions'], ['test-runner', 'fixtures'], ['compiler', 'component-model'],
  ['container-control', 'process-control'], ['container-control', 'cluster-api'],
  ['cluster-api', 'yaml-io'], ['yaml-io', 'infrastructure-spec'],
  ['metrics', 'time-series'], ['metrics', 'tracing'], ['tracing', 'process-control'],
  ['task-queue', 'parallelism'], ['parallelism', 'process-control'],
];

/**
 * r1_1: artifact graph — the capability knowledge graph.
 * Nodes: library, capability, language, runtime. No library->task edges here.
 */
export function capabilityGraph() {
  const nodes = [];
  const links = [];
  const seen = new Set();
  const add = (id, type) => {
    if (seen.has(id)) return;
    seen.add(id);
    nodes.push({ id, type });
  };

  for (const [name, language, runtime, caps] of LIBRARIES) {
    add(name, 'library');
    add(language, 'language');
    add(runtime, 'runtime');
    links.push({ source: name, target: language, relation: 'written_in' });
    links.push({ source: name, target: runtime, relation: 'runs_on' });
    for (const cap of caps) {
      add(cap, 'capability');
      links.push({ source: name, target: cap, relation: 'provides' });
    }
  }
  for (const [name, , , caps] of LIBRARIES) void name, caps;
  for (const [a, b] of CAPABILITY_LINKS) {
    add(a, 'capability');
    add(b, 'capability');
    links.push({ source: a, target: b, relation: 'related_to' });
  }
  return { nodes, links };
}

/**
 * r2_1: artifact graph — the usage graph (library -serves-> task), plus the task nodes
 * and the task's capability requirements, which are part of what is known up front.
 */
export function usageGraph() {
  const nodes = [];
  const links = [];
  const seen = new Set();
  const add = (id, type, extra = {}) => {
    if (seen.has(id)) return;
    seen.add(id);
    nodes.push({ id, type, ...extra });
  };
  for (const [task, category, , caps] of TASKS) {
    add(task, 'task', { category });
    for (const cap of caps) {
      add(cap, 'capability');
      links.push({ source: task, target: cap, relation: 'requires' });
    }
  }
  for (const [library, task] of USAGE) {
    add(library, 'library');
    links.push({ source: library, target: task, relation: 'serves' });
  }
  return { nodes, links };
}

/** r3_1*: artifact formal — one usage snippet per library. */
export function librarySnippets() {
  return LIBRARIES.map(([name, language, runtime, , snippet]) => ({
    id: name,
    language,
    runtime,
    snippet,
  }));
}

/** r4_1*: artifact language — one description per task. */
export function taskDescriptions() {
  return TASKS.map(([name, category, description]) => ({ id: name, category, description }));
}

export function libraryNames() {
  return LIBRARIES.map(([name]) => name);
}

export function taskNames() {
  return TASKS.map(([name]) => name);
}
