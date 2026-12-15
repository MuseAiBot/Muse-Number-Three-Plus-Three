"""Local offline voice engine for Muse Number Three Plus Three.

Protocol: one JSON object per line on stdin, one JSON object per line on
stdout. Logging goes to stderr only, stdout is protocol only.
Audio arrives as base64 (webm/opus from the app microphone), is written to
a temp file, transcribed locally with faster-whisper, then deleted.
The model downloads once on first use into the app data models folder,
after that transcription is fully offline. Nothing leaves this computer.
"""
import base64
import json
import os
import sys
import tempfile

DICTIONARY = {
    "git fed": "Git-FED",
    "get fed": "Git-FED",
    "fed promptly": "FedPromptly",
    "muse three": "Muse3",
    "surf fed": "Surf Fed",
    "sir fett": "Surf Fed",
}
ALLOWED_MODELS = {"tiny.en", "base.en", "small.en", "medium.en"}
_model = None
_model_name = None


def log(msg):
    print(str(msg)[:300], file=sys.stderr, flush=True)


def clean(text):
    import re

    result = " ".join((text or "").split())
    result = re.sub(r"\s+([,.!?;:])", r"\1", result)
    for spoken, written in sorted(DICTIONARY.items(), key=lambda kv: -len(kv[0])):
        result = re.sub(r"(?<!\w)" + re.escape(spoken) + r"(?!\w)", written, result, flags=re.I)
    return result.strip()


def load_model(name, model_dir):
    global _model, _model_name
    if name not in ALLOWED_MODELS:
        name = "small.en"
    if _model is not None and _model_name == name:
        return _model
    from faster_whisper import WhisperModel

    os.makedirs(model_dir, exist_ok=True)
    log(f"loading model {name} (first run downloads it once)")
    _model = WhisperModel(name, device="cpu", compute_type="int8", download_root=model_dir)
    _model_name = name
    return _model


def transcribe(req):
    audio = base64.b64decode(req.get("audio_b64") or "")
    if len(audio) < 2000:
        return {"text": "", "reason": "too-short"}
    suffix = ".webm" if "webm" in (req.get("mime") or "") else ".wav"
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as f:
            f.write(audio)
            tmp = f.name
        model = load_model(req.get("model") or "small.en", req.get("model_dir") or "models")
        prompt = ", ".join(sorted(set(DICTIONARY.values())))
        segments, _info = model.transcribe(
            tmp, language="en", beam_size=5, vad_filter=True, initial_prompt=prompt
        )
        text = clean(" ".join(s.text.strip() for s in segments))
        if not text:
            return {"text": "", "reason": "no-speech"}
        return {"text": text}
    except ModuleNotFoundError as exc:
        log(f"missing module: {exc.name}")
        return {"error": f"Voice engine is missing a part ({exc.name}). Reinstall the app."}
    except Exception as exc:  # every failure is a coded, readable error
        import traceback
        log("transcribe failed: " + traceback.format_exc()[-1200:])
        return {"error": "Voice engine failed: " + str(exc).splitlines()[0][:160]}
    finally:
        if tmp and os.path.exists(tmp):
            os.unlink(tmp)


def main():
    for line in sys.stdin:  # exits on stdin EOF, never orphans
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            print(json.dumps({"error": "Bad request to voice engine."}), flush=True)
            continue
        if req.get("type") == "ping":
            print(json.dumps({"ok": True}), flush=True)
        elif req.get("type") == "transcribe":
            print(json.dumps(transcribe(req)), flush=True)
        else:
            print(json.dumps({"error": "Unknown voice request."}), flush=True)


if __name__ == "__main__":
    main()
