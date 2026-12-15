"""Prove dictation works: feed real speech to the built voice sidecar.

Usage: python scripts/voice-smoke.py <sidecar-exe-or-py> <speech.wav>
Sends ping, then a transcribe request with the tiny.en model, and fails
unless the transcript contains the expected words. This runs in CI on
Windows against the packaged sidecar binary, so a broken voice engine
can never ship inside an installer again.
"""
import base64
import json
import subprocess
import sys

EXPECTED = ("dictate", "test")


def main():
    sidecar, wav = sys.argv[1], sys.argv[2]
    cmd = [sys.executable, sidecar] if sidecar.endswith(".py") else [sidecar]
    with open(wav, "rb") as f:
        audio_b64 = base64.b64encode(f.read()).decode()
    requests = [
        {"type": "ping"},
        {
            "type": "transcribe",
            "audio_b64": audio_b64,
            "mime": "audio/wav",
            "model": "tiny.en",
            "model_dir": "build/voice-test-models",
        },
    ]
    proc = subprocess.run(
        cmd,
        input="\n".join(json.dumps(r) for r in requests) + "\n",
        capture_output=True,
        text=True,
        timeout=600,
    )
    print("sidecar stderr tail:", proc.stderr[-3000:])
    lines = [line for line in proc.stdout.splitlines() if line.strip()]
    assert len(lines) >= 2, f"expected 2 replies, got: {proc.stdout!r}"
    ping = json.loads(lines[0])
    result = json.loads(lines[1])
    print("ping:", ping)
    print("transcribe:", result)
    assert ping.get("ok") is True, "sidecar ping failed"
    text = (result.get("text") or "").lower()
    assert text, f"no transcript: {result}"
    for word in EXPECTED:
        assert word in text, f"expected {word!r} in transcript {text!r}"
    print("VOICE SMOKE PASS:", result["text"])


if __name__ == "__main__":
    main()
