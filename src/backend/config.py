"""Validated deployment settings. Workspace business defaults live in SQLite."""
from pathlib import Path
from typing import Literal

from cryptography.fernet import Fernet
from pydantic import Field, HttpUrl, SecretStr, TypeAdapter, field_validator, model_validator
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
    smtp_host: str | None = None
    smtp_from: str | None = Field(default=None, pattern=r"^[^@\s]+@[^@\s]+$")
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_user: str | None = None
    smtp_password: SecretStr | None = None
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
        if bool(self.smtp_host) != bool(self.smtp_from):
            raise ValueError("Set SMTP_HOST and SMTP_FROM together")
        if bool(self.smtp_user) != bool(self.smtp_password) or (self.smtp_user and not self.smtp_host):
            raise ValueError("SMTP credentials need both SMTP_USER and SMTP_PASSWORD and a sender")
        if self.dealdesk_environment == "production":
            if not self.smtp_host or not self.dealdesk_origin.startswith("https://"):
                raise ValueError("Production needs SMTP and an HTTPS DEALDESK_ORIGIN")
        google = (self.google_client_id, self.google_client_secret, self.dealdesk_mail_key)
        if any(google) and not all(google):
            raise ValueError("Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and DEALDESK_MAIL_KEY together")
        if self.dealdesk_mail_key:
            Fernet(self.dealdesk_mail_key.get_secret_value())
        return self


class OfflineSettings(BaseSettings):
    model_config = Settings.model_config
    adaption_model: str = "gemma-4-31b-it"
    adaption_api_key: SecretStr | None = None
