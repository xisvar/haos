from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .db import Base, engine
from .routes_admin import router as admin_router
from .routes_people import auth, hall, public, student

app = FastAPI(title="HAOS", version="2.0.0", description="Hostel Allocation and Occupancy System")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("HAOS_CORS", "http://localhost:5173").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

Base.metadata.create_all(engine)

for r in (auth, admin_router, student, hall, public):
    app.include_router(r)


@app.get("/api/health")
def health():
    return {"ok": True}


# Serve the built frontend from the same process when it exists.
DIST = Path(os.environ.get("HAOS_WEB_DIST", Path(__file__).resolve().parents[3] / "frontend" / "dist"))
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        target = DIST / path
        if path and target.is_file():
            return FileResponse(target)
        return FileResponse(DIST / "index.html")
