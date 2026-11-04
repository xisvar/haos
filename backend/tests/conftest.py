import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
_tmp = tempfile.mkdtemp(prefix="haos-test-")
os.environ.setdefault("HAOS_DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ.setdefault("HAOS_WEB_DIST", f"{_tmp}/nodist")
