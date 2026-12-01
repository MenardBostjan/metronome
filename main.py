from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, RedirectResponse
import json
import os
app = FastAPI(title="Web Metronome API")

SETTINGS_FILE = "settings.json"
DEFAULT_SETTINGS = {
    "firstBeat": {
        "type": "triangle",
        "frequency": 1100,
        "volume": 1.0,
        "percussiveDrop": True
    },
    "mainBeat": {
        "type": "sine",
        "frequency": 850,
        "volume": 0.9,
        "percussiveDrop": True
    },
    "subBeat": {
        "type": "sine",
        "frequency": 600,
        "volume": 0.5,
        "percussiveDrop": False
    },
    "bpm": 80,
    "soundSet": "classic",
    "reverbMix": 0.15
}

# Learning Lesson (guitar strumming patterns) persistence
LEARNING_FILE = "learning.json"
DEFAULT_LEARNING = {
    "enabled": False,
    "difficulty": "All",
    "patternId": None,
    "pattern": None,
    "freeEdit": False
}

# Serve the app at the site root (or at any reverse-proxy subpath such as
# /metronome/) instead of exposing the internal /static/index.html URL.
@app.get("/", include_in_schema=False)
async def root():
    return FileResponse("static/index.html", media_type="text/html")

# Keep old bookmarks/links working. A relative redirect keeps the current
# prefix, so /metronome/static/index.html goes to /metronome/.
@app.get("/static/index.html", include_in_schema=False)
async def legacy_index():
    return RedirectResponse(url="../")

@app.get("/api/settings")
async def get_settings():
    if os.path.exists(SETTINGS_FILE):
        with open(SETTINGS_FILE, "r") as f:
            try:
                return json.load(f)
            except json.JSONDecodeError:
                return DEFAULT_SETTINGS
    return DEFAULT_SETTINGS

@app.post("/api/settings")
async def save_settings(request: Request):
    settings = await request.json()
    with open(SETTINGS_FILE, "w") as f:
        json.dump(settings, f, indent=4)
    return {"status": "success"}

@app.get("/api/learning")
async def get_learning():
    if os.path.exists(LEARNING_FILE):
        with open(LEARNING_FILE, "r") as f:
            try:
                return json.load(f)
            except json.JSONDecodeError:
                return DEFAULT_LEARNING
    return DEFAULT_LEARNING

@app.post("/api/learning")
async def save_learning(request: Request):
    learning = await request.json()
    with open(LEARNING_FILE, "w") as f:
        json.dump(learning, f, indent=4)
    return {"status": "success"}

# Mount the static assets last so the explicit routes above (including the
# legacy index redirect) take precedence.
app.mount("/static", StaticFiles(directory="static"), name="static")

if __name__ == "__main__":
    import uvicorn
    # When run directly, start uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
