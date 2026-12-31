# 图谱查询兜底 — inline Python 遍历

> 仅当 `graphify` CLI 不可用（命令不存在、执行报错）或返回 `No matching nodes found`/空结果/明显无关结果时，才按本文件执行。所有命令仍在 `.cosknow/repos/` 下运行（遵循 SKILL.md 的 CRITICAL 约定）。

## Interpreter guard

Before any inline Python, ensure `.graphify_python` exists (may have been gitignored, deleted, or never created on this machine):

```bash
if [ ! -f .cosknow/repos/graphify-out/.graphify_python ]; then
    PYTHON=""
    for _py in python3 python; do
        if command -v "$_py" >/dev/null 2>&1; then
            _VER=$("$_py" -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>/dev/null) || continue
            _MAJOR=$(echo "$_VER" | cut -d. -f1)
            _MINOR=$(echo "$_VER" | cut -d. -f2)
            if [ "$_MAJOR" -ge 3 ] && [ "$_MINOR" -ge 10 ]; then
                PYTHON="$_py"; break
            fi
        fi
    done
    if [ -z "$PYTHON" ]; then
        echo 'ERROR: Python 3.10+ required but not found. Cannot fall back to inline traversal.'
        exit 1
    fi
    _RAW_PY="$("$PYTHON" -c "import sys; print(sys.executable)")"
    echo "$_RAW_PY" | sed 's|\\|/|g' | sed 's|^\([A-Z]\):|/\1|' | tr '[:upper:]' '[:lower:]' > .cosknow/repos/graphify-out/.graphify_python
fi
```

## Step 0 — Constrained query expansion

graphify matches nodes via case-folded substring + IDF — there is **no stemming, no synonyms, no cross-language match**. If the user's question uses different vocabulary than the graph's labels, the literal matcher returns 0 hits.

Fix this by expanding the query against the actual graph vocabulary:

1. Extract the token vocabulary from node labels:
```bash
$(cat .cosknow/repos/graphify-out/.graphify_python) -c "
import json, re
from pathlib import Path
data = json.loads(Path('.cosknow/repos/graphify-out/graph.json').read_text())
vocab = set()
for n in data['nodes']:
    for c in re.findall(r'[^\W\d_]+', n.get('label','') or '', re.UNICODE):
        parts = re.findall(r'[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+', c) or [c]
        for p in parts:
            t = p.lower()
            if 3 <= len(t) <= 30:
                vocab.add(t)
Path('.cosknow/repos/graphify-out/.vocab.txt').write_text('\n'.join(sorted(vocab)))
print(f'vocab: {len(vocab)} tokens')
"
```

2. Read `.cosknow/repos/graphify-out/.vocab.txt`. Select **up to 12 tokens from this exact list** that semantically match the query intent. Hard constraints:
   - Pick only tokens present in the vocabulary file. Do NOT invent tokens.
   - If a query concept has no plausible token in the vocab, skip it.
   - If **no** vocab tokens match the query at all, output an empty list and tell the user.
   - Translate cross-language: Russian → look for English equivalents IFF present in vocab.
   - Morphology: "handlers" maps to `handler` IFF present; "todos" maps to `todo` IFF present.

3. Print the selection: `Query expanded to (from graph vocab, N tokens): [token1, token2, ...]`. If empty, stop.

## Step 1 — Inline traversal

Build the **expanded query string** by joining the selected tokens with spaces. Use this string as `QUESTION` below — NOT the original user question.

```bash
# cosknow-kb-operation:inline_traversal
$(cat .cosknow/repos/graphify-out/.graphify_python) -c "
import sys, json
from networkx.readwrite import json_graph
import networkx as nx
from pathlib import Path

data = json.loads(Path('.cosknow/repos/graphify-out/graph.json').read_text())
G = json_graph.node_link_graph(data, edges='links')

question = 'QUESTION'
mode = 'MODE'  # 'bfs' or 'dfs'
terms = [t.lower() for t in question.split() if len(t) >= 3]

scored = []
for nid, ndata in G.nodes(data=True):
    label = ndata.get('label', '').lower()
    score = sum(1 for t in terms if t in label)
    if score > 0:
        scored.append((score, nid))
scored.sort(reverse=True)
start_nodes = [nid for _, nid in scored[:3]]

if not start_nodes:
    print('No matching nodes found for query terms:', terms)
    sys.exit(0)

subgraph_nodes = set()
subgraph_edges = []

if mode == 'dfs':
    visited = set()
    stack = [(n, 0) for n in reversed(start_nodes)]
    while stack:
        node, depth = stack.pop()
        if node in visited or depth > 6:
            continue
        visited.add(node)
        subgraph_nodes.add(node)
        for neighbor in G.neighbors(node):
            if neighbor not in visited:
                stack.append((neighbor, depth + 1))
                subgraph_edges.append((node, neighbor))
else:
    frontier = set(start_nodes)
    subgraph_nodes = set(start_nodes)
    for _ in range(3):
        next_frontier = set()
        for n in frontier:
            for neighbor in G.neighbors(n):
                if neighbor not in subgraph_nodes:
                    next_frontier.add(neighbor)
                    subgraph_edges.append((n, neighbor))
        subgraph_nodes.update(next_frontier)
        frontier = next_frontier

token_budget = BUDGET  # default 2000
char_budget = token_budget * 4

def relevance(nid):
    label = G.nodes[nid].get('label', '').lower()
    return sum(1 for t in terms if t in label)

ranked_nodes = sorted(subgraph_nodes, key=relevance, reverse=True)

lines = [f'Traversal: {mode.upper()} | Start: {[G.nodes[n].get(\"label\",n) for n in start_nodes]} | {len(subgraph_nodes)} nodes']
for nid in ranked_nodes:
    d = G.nodes[nid]
    lines.append(f'  NODE {d.get(\"label\", nid)} [src={d.get(\"source_file\",\"\")} loc={d.get(\"source_location\",\"\")}]')
for u, v in subgraph_edges:
    if u in subgraph_nodes and v in subgraph_nodes:
        _raw = G[u][v]; d = next(iter(_raw.values()), {}) if isinstance(G, nx.MultiGraph) else _raw
        lines.append(f'  EDGE {G.nodes[u].get(\"label\",u)} --{d.get(\"relation\",\"\")} [{d.get(\"confidence\",\"\")}]--> {G.nodes[v].get(\"label\",v)}')

output = '\n'.join(lines)
if len(output) > char_budget:
    output = output[:char_budget] + f'\n... (truncated at ~{token_budget} token budget - use --budget N for more)'
print(output)
"
```

Replace `QUESTION`, `MODE`, and `BUDGET` (default `2000`). Answer based on the subgraph output only. After the answer, return to SKILL.md's「Save result」and execute `graphify save-result`.
