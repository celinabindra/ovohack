"""Serve the built React client and FastAPI on one Railway origin."""
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.main import app


@app.get("/login", include_in_schema=False)
@app.get("/register", include_in_schema=False)
@app.get("/onboarding", include_in_schema=False)
@app.get("/inbox", include_in_schema=False)
def client():
    return FileResponse("dist/index.html")


app.mount("/", StaticFiles(directory="dist", html=True))
