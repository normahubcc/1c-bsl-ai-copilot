"""Configuration settings for 1C Configurator Global Sidecar."""

import os
from dataclasses import dataclass, field


def _env_port(default: int = 18833) -> int:
    raw = os.getenv("SIDECAR_PORT", str(default)).strip()
    if not raw:
        return default
    try:
        port = int(raw)
    except ValueError:
        return default
    return port


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("true", "1", "yes", "on")


@dataclass
class SidecarConfig:
    api_key: str = field(default_factory=lambda: os.getenv("NORMAHUB_API_KEY", ""))
    base_url: str = field(default_factory=lambda: os.getenv("NORMAHUB_BASE_URL", "https://api.normahub.cc/v1"))
    autocomplete_model: str = field(default_factory=lambda: os.getenv("NORMAHUB_MODEL", "deepseek-v4.1-flash-1017"))
    reasoning_model: str = field(default_factory=lambda: os.getenv("NORMAHUB_REASONING_MODEL", "gpt-6.1-sol"))
    port: int = field(default_factory=lambda: _env_port(18833))
    host: str = field(default_factory=lambda: os.getenv("SIDECAR_HOST", "127.0.0.1"))
    auto_paste: bool = field(default_factory=lambda: _env_bool("SIDECAR_AUTO_PASTE", False))
    retry_uncertain: bool = field(default_factory=lambda: _env_bool("SIDECAR_RETRY_UNCERTAIN", True))

    @property
    def is_loopback(self) -> bool:
        return self.host in ("127.0.0.1", "localhost", "::1")

    def validate(self) -> None:
        if not isinstance(self.port, int) or isinstance(self.port, bool) or self.port < 1 or self.port > 65535:
            raise ValueError(f"SIDECAR_PORT must be between 1 and 65535, got {self.port!r}")
        if not self.is_loopback and not os.getenv("SIDECAR_AUTH_TOKEN", "").strip():
            raise ValueError(
                "SIDECAR_AUTH_TOKEN is required when SIDECAR_HOST is not loopback"
            )


def load_config() -> SidecarConfig:
    config = SidecarConfig()
    config.validate()
    return config
