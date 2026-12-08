"""Vercel Python Function entrypoint for the existing FastAPI application.

Vercel's Python runtime serves the ASGI application exported as ``app`` from
modules under ``api/``. ``main.py`` remains the single implementation - this
module only adds its own directory to ``sys.path`` (so ``main`` resolves even
when the runtime's working directory differs) and re-exports the app.
"""
import os
import sys

sys.path.append(os.path.dirname(__file__))

from main import app  # noqa: E402,F401

__all__ = ["app"]
