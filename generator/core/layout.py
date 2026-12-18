"""Phase 7-2: strict layout selection for generated topology."""
import math
from itertools import combinations
import networkx as nx
from generator.core.layout_optimizer import normalize_positions, calculate_spacing_score
from generator.core.layout_validator import validate_layout
from generator.core.graph import generate_topology


def layout_issues(graph, positions):
    issues = validate_layout(graph, positions)
    for n in graph:
        for a,b in combinations(graph[n], 2):
            x,y = positions[n]
            u = (positions[a][0]-x, positions[a][1]-y)
            v = (positions[b][0]-x, positions[b][1]-y)
            denom = math.hypot(*u)*math.hypot(*v)
            if not denom or sum(i*j for i,j in zip(u,v))/denom > math.cos(math.radians(15)):
                issues.append(f'接続角度不足: {a}-{n}-{b}')
    return issues


def select_layout(graph, attempts=24):
    if attempts < 1:
        raise ValueError('attempts must be positive')
    candidates = [('planar', nx.planar_layout(graph)), ('circle', nx.circular_layout(graph))]
    for seed in range(attempts):
        candidates.append((f'spring_{seed}', nx.spring_layout(graph, seed=seed, iterations=150)))
    best = None
    for name, raw in candidates:
        pos = normalize_positions(raw)
        if layout_issues(graph, pos):
            continue
        score = calculate_spacing_score(graph, pos)
        if best is None or score > best[0]:
            best = score, pos, name
    return best


def generate_laid_out(level, seed, retries=20, attempts=24):
    for offset in range(retries):
        actual = seed + offset
        graph, route = generate_topology(level, actual)
        result = select_layout(graph, attempts)
        if result is not None:
            score, pos, name = result
            return graph, route, pos, name, actual, score
    raise RuntimeError(f'{level}: no acceptable layout in {retries} attempts from seed {seed}')
