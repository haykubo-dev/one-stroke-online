"""Compatibility CLI; prefer python -m generator.tools.migrate ."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from generator.tools.migrate import main
if __name__ == "__main__":
    raise SystemExit(main())
