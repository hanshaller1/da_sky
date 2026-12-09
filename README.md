# DA SKY – Studio-Reverb im Browser

Ein hochwertiger algorithmischer Hall als Web-App, inspiriert von großen Studio-Hallpedalen.
Die komplette DSP läuft in einem **AudioWorklet** mit 32-Bit-Float bei der Samplerate deines Audio-Geräts. Es gibt keinen Server und keine Abhängigkeiten.

## Als Plugin in PHASE

`npm run build:plugin` erzeugt mit Node.js die eigenständige Datei `phasefx/da-sky.phasefx.js`. Die eingecheckte Datei ist direkt verwendbar.

1. In Chrome oder Edge unter **Studio-Einstellungen → Effekt-Plugins** den Ordner `phasefx` wählen. **DA SKY** erscheint mit dem Status **geladen**.
2. Unter **Effects → Reverb** den Modus **Plugin: DA SKY** auswählen, **BASE ON** einschalten und mit **Öffnen** das DA-SKY-Pedal anzeigen.
3. Für einen Send unter **Master FX → Send 1** oder **Send 2** den Effekt **DA SKY** auswählen, den Send vom Track aus speisen und mit **Öffnen** das Pedal anzeigen. **Return** bestimmt den Hallpegel.

Mit PHASEs Plugin-Erweiterung 1.2 zeigt der Track-Slot **Decay, Pre-Delay, Mix, Tone und Mod**. Im Send blendet PHASE **Mix** aus. Das Fenster nutzt die Pedalansicht der Web-App mit zwölf Maschinentasten, allen Effektreglern, LCD, Spektrum und Pegeln. Mix und Kill Dry sind im Send gesperrt. Die 16 Werksklänge lassen sich als Einstellungen ins aktuelle PHASE-Projekt übernehmen und jeweils mit einem Undo-Schritt rückgängig machen. Alle 14 Parameter bleiben in Track FX für P-Locks und die Track-Matrix verfügbar, auch wenn sie im Panel ausgeblendet sind.

**Machine** wählt eine der zwölf Hallmaschinen. **Decay** und **Pre-Delay** verwenden Sekunden, **Low Cut** und **High Cut** Hertz. **Bass Decay** gibt die Abklingzeit der Bässe relativ zur Hallfahne an. **Param 1** und **Param 2** hängen von der Maschine ab. Das Plugin-Fenster zeigt deren Bedeutung und Einheit, etwa Echo-Zeit oder Shimmer-Intervall. Das Pedal nutzt für Decay den Reglerweg der gewählten Maschine. Eine Maschinenwahl in PHASE erhält die anderen Reglerwerte. Die Modulation läuft frei. DA SKY meldet PHASE für den WAV-Export 60 Sekunden Ausklang je Instanz. **Infinite** kann darüber hinaus klingen.

`reverb-core.js` enthält den gemeinsamen DSP. `reverb-worklet.js` ergänzt für die Web-App Ausgangspegel, Soft-Limiter und Bypass mit Trails. Eingangsverstärkung, Quellen, Gerätewahl, MIDI und die Benutzer-Preset-Bank gehören zur eigenständigen Web-App. Die Web-App und das Plugin-Fenster teilen die Reglergrafik, das Spektrum sowie Maschinen- und Werksdaten. Im Plugin-Fenster greift die Original-CSS auf lokal verfügbare Schriften zurück. PHASE lädt die Plugin-Datei lokal, speichert die Werte mit dem Projekt und übernimmt Routing und Bypass.


## Maschinen

| # | Maschine | Param 1 | Param 2 |
|---|----------|---------|---------|
| 1 | Room | Größe | Early Reflections |
| 2 | Hall | Größe | Early Reflections |
| 3 | Plate | Diffusion | Plattengröße |
| 4 | Spring | Dwell (Drive) | Anzahl Federn |
| 5 | Swell | Anstiegszeit | Nur Hall / Hall + Dry |
| 6 | Bloom | Länge | Feedback |
| 7 | Nebula | Diffusion | Drift |
| 8 | Choir | Vokal (A–U) | Chor-Anteil |
| 9 | Shimmer | Shimmer-Anteil | Intervall (+Okt, +Quinte, +Quarte, +Okt+Quinte, +2 Okt, −Okt, ±Okt) |
| 10 | Echoverb | Echo-Zeit | Echo-Feedback |
| 11 | Inverse | Reverse / Gate / Swoosh | Diffusion |
| 12 | Early | Raumgröße | Breite |

Alle Maschinen teilen sich **Decay, Pre-Delay, Mix, Tone und Mod**. Unter *Erweitert* liegen **Low End** (Nachhallzeit der Bässe), **Low Cut, High Cut, Breite und Output** sowie **Kill Dry** und **Trails**.
Die Fußschalter steuern Preset ◀/▶, **Infinite** (Freeze) und **Bypass mit Trails**.

## Engine

- 8-Kanal-Feedback-Delay-Netzwerk mit Hadamard-Matrix
- modulierte Delay-Leitungen mit Hermite-Interpolation (Chorus-freie Dichte bis üppige Modulation)
- Allpass-Diffusion im Eingang und in jeder Rückkopplungsschleife
- Zweiband-Decay (eigene Nachhallzeit für Bässe) und HF-Dämpfung
- Early Reflections als Multi-Tap, Pre-Delay bis 500 ms
- Shimmer: granularer Pitch-Shifter in der Rückkopplung mit Pegelregelung
- Spring: dispersive Allpass-Kaskaden (Chirp) in drei Federn je Kanal
- Soft-Limiter am Ausgang

## Eingänge

- **Demo-Signale** (Gitarre, E-Piano, Drums, Snare), im Browser synthetisiert
- **Audiodateien** (WAV, MP3, FLAC, OGG, …) per Auswahl oder Drag & Drop
- **Live-Input**: Audio-Interface, Elektron Syntakt (USB-Audio, class compliant), Mikrofon
  - Geräte- und Kanalwahl (1+2, 3+4, … oder einzelne Kanäle mono)
  - Echo-Unterdrückung, Rauschfilter und automatische Pegelung sind abgeschaltet
  - Ausgangsgerät wählbar (Chrome/Edge), z. B. zurück aufs Interface
- **MIDI** (Chrome/Edge/Firefox): Program Change → Preset, CCs:

| CC | Funktion | CC | Funktion |
|----|----------|----|----------|
| 20 | Decay | 26 | Mod |
| 21 | Pre-Delay | 27 | Low End |
| 22 | Mix | 28 | Maschine (0–127 → 12 Typen) |
| 23 | Tone | 29 | Infinite (≥ 64 an) |
| 24 | Param 1 | 30 | Bypass (≥ 64) |
| 25 | Param 2 | 31 | Output |

### Tipps für Syntakt & Interfaces

- Den Syntakt per USB anschließen. Im Syntakt unter *Settings → System → USB Config* einen Modus mit USB-Audio wählen (z. B. *Audio/MIDI*). Er erscheint dann als Eingangsgerät.
- Für die niedrigste Latenz Ein- und Ausgang auf **dasselbe** Interface legen und Kopfhörer nutzen.
- Hört man das Direktsignal schon über das Interface (Direct Monitoring), **Kill Dry** einschalten.
- Chrome und Edge bieten die meisten Funktionen (Ausgangswahl, Web MIDI).

## Lokal starten

Live-Input braucht einen sicheren Kontext (https oder localhost):

```bash
python3 -m http.server 8000
```

Dann `http://localhost:8000` öffnen.

## Tastatur

`Leertaste` Demo · `F` Infinite · `B` Bypass · `←` `→` Presets · Regler: ziehen, Mausrad, Pfeiltasten, Doppelklick = Standardwert, `Shift` = fein
