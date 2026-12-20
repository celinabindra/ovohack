"""Validated deployment settings. Workspace business defaults live in SQLite."""
from pathlib import Path
from typing import Literal

from cryptography.fernet import Fernet
from pydantic import HttpUrl, SecretStr, TypeAdapter, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8-sig", env_ignore_empty=True,
        extra="ignore", frozen=True, hide_input_in_errors=True,
    )
    dealdesk_environment: Literal["development", "production"] = "development"
    dealdesk_origin: str = "http://localhost:5173"
    ovohack_db: Path = Path("data/ovohack.db")
    dealdesk_log_level: Literal["debug", "info", "warning", "error"] = "info"
    dealdesk_seed_dir: Path = Path(__file__).parent / "defaults"
    google_client_id: str | None = None
    google_client_secret: SecretStr | None = None
    dealdesk_mail_key: SecretStr | None = None

    @field_validator("dealdesk_origin")
    @classmethod
    def origin(cls, value):
        url = TypeAdapter(HttpUrl).validate_python(value)
        if url.username or url.password or url.query or url.fragment or url.path != "/":
            raise ValueError("Expected a browser origin without a path or credentials")
        return str(url).rstrip("/")

    @model_validator(mode="after")
    def validate_connections(self):
        if bool(self.google_client_id) != bool(self.google_client_secret):
            raise ValueError("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together")
        if self.dealdesk_environment == "production":
            if not self.google_client_id or not self.dealdesk_origin.startswith("https://"):
                raise ValueError("Production needs Google sign-up verification and an HTTPS DEALDESK_ORIGIN")
        if self.dealdesk_mail_key:
            Fernet(self.dealdesk_mail_key.get_secret_value())
        return self


class AdaptionSettings(BaseSettings):
    model_config = Settings.model_config
    adaption_model: str = "gemma-4-31b-it"
    adaption_api_key: SecretStr | None = None
