"""Write contracts/openapi.json from the FastAPI app (source of truth for the web client)."""

import json
import os
import pathlib

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("SCHEDULER_ENABLED", "false")

from app.main import app  # noqa: E402

out = pathlib.Path(__file__).resolve().parents[2] / "contracts" / "openapi.json"
out.write_text(json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n")
print(f"wrote {out}")
