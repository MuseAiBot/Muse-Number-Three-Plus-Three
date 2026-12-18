// Windows CI gate: SAPI must synthesize real speech before packaging.
// Same engine the app speaks through. Synthesizes a sentence to WAV and
// verifies the audio is not silence by measuring sample energy.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const out = path.join(process.cwd(), 'build', 'tts-test.wav');
fs.mkdirSync(path.dirname(out), { recursive: true });
const script = [
  'Add-Type -AssemblyName System.Speech',
  '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  '$voices = @($synth.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name })',
  'Write-Output ("VOICES " + ($voices -join ", "))',
  `\$synth.SetOutputToWaveFile("${out.replace(/\\/g, '\\\\')}")`,
  '$synth.Speak("Git Fed, text to speech is working. Muse Number Three Plus Three can read to you.")',
  '$synth.Dispose()',
].join('\n');
const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', timeout: 60000 });
console.log(run.stdout || '');
if (run.status !== 0) { console.error('TTS PROOF FAIL powershell', run.status, run.stderr); process.exit(1); }
const wav = fs.readFileSync(out);
// 16-bit PCM samples after the 44-byte header (close enough for energy).
let sum = 0; let count = 0; let peak = 0;
for (let i = 44; i + 1 < wav.length; i += 2) {
  const s = wav.readInt16LE(i);
  sum += s * s; count += 1; peak = Math.max(peak, Math.abs(s));
}
const rms = count ? Math.sqrt(sum / count) : 0;
console.log(`TTS-SMOKE bytes=${wav.length} samples=${count} rms=${rms.toFixed(1)} peak=${peak}`);
const ok = wav.length > 20000 && rms > 100 && peak > 1000;
console.log(ok ? 'TTS PROOF PASS' : 'TTS PROOF FAIL silent');
process.exit(ok ? 0 : 1);
