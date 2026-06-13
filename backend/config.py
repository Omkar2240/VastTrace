# config.py
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    # Define variables with type hints (Pydantic validates these at startup)
    APP_NAME: str = "My FastAPI App"
    DEBUG: bool = False
    GROQ_API_KEY: str 
    TAVILY_API_KEY: str
    

    # Configuration for Pydantic to read from a .env file
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

@lru_cache
def get_settings():
    """
    Creates a cached instance of the settings.
    Using lru_cache ensures the .env file is only read once, 
    instead of on every single API request.
    """
    return Settings() # type: ignore
