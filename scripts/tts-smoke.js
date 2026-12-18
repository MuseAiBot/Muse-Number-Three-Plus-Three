// Windows CI gate: the app must actually speak before packaging.
// Loads a blank page in Electron, lists system voices, speaks one
// sentence, and passes only when the utterance ends without error.
const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true } });
  await win.loadURL('about:blank');
  const result = await win.webContents.executeJavaScript(`new Promise((resolve) => {
    const out = { has: 'speechSynthesis' in window, voices: 0, names: [], events: [] };
    if (!out.has) return resolve(out);
    const collect = () => {
      const voices = speechSynthesis.getVoices();
      out.voices = voices.length;
      out.names = voices.slice(0, 8).map((v) => v.name + ' (' + v.lang + ')');
      return voices;
    };
    let voices = collect();
    const speakNow = () => {
      voices = collect();
      const u = new SpeechSynthesisUtterance('Git Fed text to speech test');
      const en = voices.find((v) => /^en/i.test(v.lang)) || voices[0];
      if (en) u.voice = en;
      u.onstart = () => out.events.push('start');
      u.onend = () => { out.events.push('end'); resolve(out); };
      u.onerror = (e) => { out.events.push('error:' + e.error); resolve(out); };
      speechSynthesis.speak(u);
      setTimeout(() => { out.events.push('timeout'); resolve(out); }, 25000);
    };
    if (voices.length) speakNow();
    else {
      speechSynthesis.onvoiceschanged = () => { if (speechSynthesis.getVoices().length) speakNow(); };
      setTimeout(() => { if (!out.events.length) speakNow(); }, 5000);
    }
  })`);
  console.log('TTS-SMOKE', JSON.stringify(result));
  const ok = result.has && result.voices > 0 && result.events.includes('end');
  console.log(ok ? 'TTS PROOF PASS' : 'TTS PROOF FAIL');
  app.exit(ok ? 0 : 1);
});
