FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY src/frontend/ src/frontend/
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml ./
COPY src/backend/ src/backend/
RUN pip install --no-cache-dir ".[ai]"
COPY --from=frontend /app/dist dist/
COPY web.py ./
ENV DEALDESK_ENVIRONMENT=production OVOHACK_DB=/data/ovohack.db
CMD ["sh", "-c", "dealdesk install && exec uvicorn web:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log"]
