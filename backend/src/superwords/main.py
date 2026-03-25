"""FastAPI application entry point."""

# IMPORTANT: This must be the very first import to patch torch.load
# before any pyannote/diart imports happen
import superwords.torch_patch  # noqa: F401

from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from superwords.api.websocket import router as websocket_router

# Load environment variables from .env file
# Path: src/superwords/main.py -> parent x3 -> backend/.env
env_path = Path(__file__).parent.parent.parent / ".env"
load_dotenv(env_path)

app = FastAPI(
    title="Superwords API",
    description="Real-time audio captioning with speaker diarization",
    version="0.1.0",
)

# CORS configuration for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(websocket_router)


@app.get("/")
async def root():
    """Health check endpoint."""
    return {"status": "ok", "service": "superwords"}


@app.get("/health")
async def health():
    """Health check endpoint."""
    return {"status": "healthy"}
