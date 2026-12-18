from fastapi import FastAPI

app = FastAPI(title="ovohack")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
