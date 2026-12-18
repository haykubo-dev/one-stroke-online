"""Phase 7-1 diagnostic CLI; does not publish puzzles."""
import argparse
import json
from generator.core.graph import generate_topology, TOPOLOGY_PRESETS

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--level', choices=TOPOLOGY_PRESETS, default='NORMAL')
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--count', type=int, default=1)
    args = parser.parse_args()
    if args.count < 1:
        parser.error('--count must be positive')
    for i in range(args.count):
        graph, route = generate_topology(args.level, args.seed+i)
        print(json.dumps({'preset':args.level, 'seed':args.seed+i,
            'nodeCount':len(graph), 'edgeCount':graph.number_of_edges(),
            'oddNodes':[n for n,d in graph.degree() if d%2],
            'edges':sorted(tuple(sorted(e)) for e in graph.edges()),
            'solution':route}, ensure_ascii=False))

if __name__ == '__main__':
    main()
