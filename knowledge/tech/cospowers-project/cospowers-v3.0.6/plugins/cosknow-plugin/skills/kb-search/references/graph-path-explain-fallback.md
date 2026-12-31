# /graphify path 与 explain 的 inline 兜底

> 仅当 `graphify path` / `graphify explain` CLI 不可用（命令不存在、执行报错）时，才按本文件执行。所有命令仍在 `.cosknow/repos/` 下运行（遵循 SKILL.md 的 CRITICAL 约定）。前置：`.graphify_python` 已就绪（若不确定，先执行 `references/graph-traversal-fallback.md` 的 Interpreter guard）。

## path — 最短路径

```bash
# cosknow-kb-operation:inline_traversal
$(cat .cosknow/repos/graphify-out/.graphify_python) -c "
import json, sys, networkx as nx
from networkx.readwrite import json_graph
from pathlib import Path

data = json.loads(Path('.cosknow/repos/graphify-out/graph.json').read_text())
G = json_graph.node_link_graph(data, edges='links')

a_term = 'NODE_A'
b_term = 'NODE_B'

def find_node(term):
    term = term.lower()
    scored = sorted(
        [(sum(1 for w in term.split() if w in G.nodes[n].get('label','').lower()), n)
         for n in G.nodes()],
        reverse=True
    )
    return scored[0][1] if scored and scored[0][0] > 0 else None

src = find_node(a_term)
tgt = find_node(b_term)

if not src or not tgt:
    print(f'Could not find nodes matching: {a_term!r} or {b_term!r}')
    sys.exit(0)

try:
    path = nx.shortest_path(G, src, tgt)
    print(f'Shortest path ({len(path)-1} hops):')
    for i, nid in enumerate(path):
        label = G.nodes[nid].get('label', nid)
        if i < len(path) - 1:
            _raw = G[nid][path[i+1]]; edge = next(iter(_raw.values()), {}) if isinstance(G, nx.MultiGraph) else _raw
            rel = edge.get('relation', '')
            conf = edge.get('confidence', '')
            print(f'  {label} --{rel}--> [{conf}]')
        else:
            print(f'  {label}')
except nx.NetworkXNoPath:
    print(f'No path found between {a_term!r} and {b_term!r}')
except nx.NodeNotFound as e:
    print(f'Node not found: {e}')
"
```

Explain the path in plain language. Then return to SKILL.md's「Save result」and execute `graphify save-result --type path_query`.

## explain — 单节点解释

```bash
# cosknow-kb-operation:inline_traversal
$(cat .cosknow/repos/graphify-out/.graphify_python) -c "
import json, sys, networkx as nx
from networkx.readwrite import json_graph
from pathlib import Path

data = json.loads(Path('.cosknow/repos/graphify-out/graph.json').read_text())
G = json_graph.node_link_graph(data, edges='links')

term = 'NODE_NAME'
term_lower = term.lower()

scored = sorted(
    [(sum(1 for w in term_lower.split() if w in G.nodes[n].get('label','').lower()), n)
     for n in G.nodes()],
    reverse=True
)
if not scored or scored[0][0] == 0:
    print(f'No node matching {term!r}')
    sys.exit(0)

nid = scored[0][1]
data_n = G.nodes[nid]
print(f'NODE: {data_n.get(\"label\", nid)}')
print(f'  source: {data_n.get(\"source_file\",\"unknown\")}')
print(f'  type: {data_n.get(\"file_type\",\"unknown\")}')
print(f'  degree: {G.degree(nid)}')
print()
print('CONNECTIONS:')
for neighbor in G.neighbors(nid):
    _raw = G[nid][neighbor]; edge = next(iter(_raw.values()), {}) if isinstance(G, nx.MultiGraph) else _raw
    nlabel = G.nodes[neighbor].get('label', neighbor)
    rel = edge.get('relation', '')
    conf = edge.get('confidence', '')
    src_file = G.nodes[neighbor].get('source_file', '')
    print(f'  --{rel}--> {nlabel} [{conf}] ({src_file})')
"
```

Write a 3-5 sentence explanation, using source locations as citations. Then return to SKILL.md's「Save result」and execute `graphify save-result --type explain`.
