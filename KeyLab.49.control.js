/**
 * ╔══════════════════════════════════════════════════════════════════════╗
 *  Arturia KeyLab Essential 49 — Script Personalizado para Bitwig 6
 *  Versión 7.1 — MPC Workflow Edition + Feedback de valores (dv)
 *
 *  NUEVO en v7.1:
 *  ✅ Popups con valores reales (ej: "Track 1 Vol: -6.2 dB") usando displayedValue()
 *  ✅ Misma lógica que el script Oxygen: observa y guarda los valores formateados
 *
 *  MANTIENE:
 *  - Cuantización rápida (Shift+METRO/PUNCH)
 *  - Tap Tempo, Note Repeat, Groove, Browser
 *  - Modos DEVICE / MIXER / SENDS / DRUM
 *  - Pads: NOTES / CLIPS / SCENES
 *  - Encoders: RC sin Shift, navegación con Shift (invertido)
 * ╚══════════════════════════════════════════════════════════════════════╝
 */

// ════════════════════════════════════════════════════════════════════════
//  CONFIGURACIÓN
// ════════════════════════════════════════════════════════════════════════
var KNOB_SENSITIVITY = 0.8;
var MAX_KNOB_STEP    = 3;
var ENCODER_CC       = 60;

var QUANTIZE_AMOUNT_STRICT = 1.0;   // Shift+METRO: cuantiza al 100%
var QUANTIZE_AMOUNT_GROOVE = 0.5;   // Shift+PUNCH: cuantiza al 50%

// ════════════════════════════════════════════════════════════════════════
//  API
// ════════════════════════════════════════════════════════════════════════
loadAPI(17);
host.setShouldFailOnDeprecatedUse(false);

host.defineController(
  "Arturia",
  "KeyLab Essential 49 MPC v7.1",
  "7.1",
  "f1e2d3c4-b5a6-4789-0abc-def012345679",
  "Custom Script"
);

host.defineMidiPorts(2, 0);

host.addDeviceNameBasedDiscoveryPair(
  ["Arturia KeyLab Essential 49 DAW", "Arturia KeyLab Essential 49 MIDI 1"], []
);

// ════════════════════════════════════════════════════════════════════════
//  MAPA DE CCs / NOTAS — DAW port
// ════════════════════════════════════════════════════════════════════════

var KNOB_CC       = [16, 17, 18, 19, 20, 21, 22, 23];
var CC_KNOB9      = 0;
var FADER9_PB_CH  = 8;

var NOTE_ENC_CLICK = 84;
var NOTE_ENC_LEFT  = 98;
var NOTE_ENC_RIGHT = 99;
var NOTE_PRESET    = 100;
var NOTE_CATCHAR   = 101;
var NOTE_SAVE  = 80;
var NOTE_UNDO  = 81;
var NOTE_LOOP  = 86;
var NOTE_PUNCH = 88;   // ← Shift+PUNCH = Quantize 50%
var NOTE_METRO = 89;   // ← Shift+METRO = Quantize 100%
var NOTE_RWD   = 91;   // ← TAP TEMPO (nuevo)
var NOTE_FFW   = 92;   // ← Shift+FFW = ciclar subdivisión NoteRepeat
var NOTE_STOP  = 93;   // ← SHIFT modifier
var NOTE_PLAY  = 94;
var NOTE_REC   = 95;

// ════════════════════════════════════════════════════════════════════════
//  PADS — MIDI 1 port, Canal 10, Notas 36-43
// ════════════════════════════════════════════════════════════════════════
var PAD_NOTES = [36, 37, 38, 39, 40, 41, 42, 43];
var PAD_CH    = 9;

// ════════════════════════════════════════════════════════════════════════
//  ESTADO GLOBAL
// ════════════════════════════════════════════════════════════════════════

var CTRL_MODE       = "DEVICE";
var PADS_BANK       = "NOTES";
var shiftHeld       = false;
var stopUsedAsShift = false;
var panelLayout     = "ARRANGE";
var browserOpen     = false;
var browserColIdx   = 0;
var focusMode       = "below";

var tapTimestamps   = [];
var TAP_MAX_INTERVAL_MS = 3000;

var isNoteRepeatOn = false;
var padArp;

// ─── NOTE REPEAT — 18 subdivisiones con tresillos y puntillos ─────────────────
const NR_DIV_NAMES = [
  "1 Bar", "1 Bar D", "1 Bar T",
  "1/2",   "1/2D",    "1/2T",
  "1/4",   "1/4D",    "1/4T",
  "1/8",   "1/8D",    "1/8T",
  "1/16",  "1/16D",   "1/16T",
  "1/32",  "1/32D",   "1/32T"
];

const NR_RATES = [
  4.0,      6.0,      2.666667,
  2.0,      3.0,      1.333333,
  1.0,      1.5,      0.666667,
  0.5,      0.75,     0.333333,
  0.25,     0.375,    0.166667,
  0.125,    0.1875,   0.083333
];

let nrDivIndex = 3; // inicia en 1/4

// ════════════════════════════════════════════════════════════════════════
//  ALMACÉN DE VALORES MOSTRADOS (para popups con feedback real)
// ════════════════════════════════════════════════════════════════════════
var dv = {
    cursorVol:    "",
    trackVol:     [],   // índices 0-7
    trackPan:     [],
    sends:        [],
    macros:       [],
    drumVol:      [],   // índices 0-15
    drumPan:      []
};

// ════════════════════════════════════════════════════════════════════════
//  OBJETOS BITWIG
// ════════════════════════════════════════════════════════════════════════
var globalGroove;
var transport, application, browser;
var cursorTrack, cursorDevice, cursorClip;
var rcKnobs, rcFaders;
var trackBank, sceneBank;
var drumPadBank;
var padsNoteInput;
var browserCursorResults, browserCursorCategory, browserCursorCreator;
var drumPadOffset = 0;

var grooveEnabled      = false;
var grooveSavedShuffle = 0.5;
var grooveSavedAccent  = 0.5;

var grooveShuffleRateIdx = 0;
var grooveAccentRateIdx  = 0;

var SHUFFLE_RATE_NAMES = ["1/8",  "1/16"];
var SHUFFLE_RATE_VALS  = [0.0,    1.0  ];

var ACCENT_RATE_NAMES  = ["1/4",  "1/8",  "1/16"];
var ACCENT_RATE_VALS   = [0.0,    0.5,    1.0  ];

// ════════════════════════════════════════════════════════════════════════
//  INIT
// ════════════════════════════════════════════════════════════════════════
function init() {
  var i;

  transport   = host.createTransport();
  transport.tempo().markInterested();
  application = host.createApplication();

  cursorTrack = host.createCursorTrack(
    "KLE49_CURSOR", "KLE49 Cursor", 8, 8, true
  );

  cursorClip = host.createLauncherCursorClip(16, 128);

  cursorDevice = cursorTrack.createCursorDevice(
    "KLE49_DEVICE", "KLE49 Device", 0,
    CursorDeviceFollowMode.FOLLOW_SELECTION
  );

  rcKnobs  = cursorDevice.createCursorRemoteControlsPage("KLE Knobs",  8, "");
  rcFaders = cursorDevice.createCursorRemoteControlsPage("KLE Faders", 8, "");
  rcFaders.selectNextPage(false);

  for (i = 0; i < 8; i++) {
    rcKnobs.getParameter(i).setIndication(true);
    rcFaders.getParameter(i).setIndication(true);
  }

  trackBank = host.createMainTrackBank(8, 8, 8);
  trackBank.followCursorTrack(cursorTrack);

  sceneBank = host.createSceneBank(8);

  drumPadBank = cursorDevice.createDrumPadBank(16);
  drumPadBank.setIndication(true);
  for (i = 0; i < 16; i++) {
    drumPadBank.getItemAt(i).volume().markInterested();
    drumPadBank.getItemAt(i).pan().markInterested();
    drumPadBank.getItemAt(i).mute().markInterested();
    drumPadBank.getItemAt(i).solo().markInterested();
    drumPadBank.getItemAt(i).exists().markInterested();
    drumPadBank.getItemAt(i).volume().setIndication(true);
    drumPadBank.getItemAt(i).pan().setIndication(true);
  }

  browser = host.createPopupBrowser();
  browser.exists().markInterested();
  browser.exists().addValueObserver(function(open) {
    browserOpen  = open;
    browserColIdx = 0;
  });

  browserCursorResults  = browser.resultsColumn().createCursorItem();
  browserCursorCategory = browser.categoryColumn().createCursorItem();
  browserCursorCreator  = browser.creatorColumn().createCursorItem();

  application.panelLayout().addValueObserver(function(layout) {
    panelLayout = layout;
  });

  // ── OBSERVERS PARA VALORES MOSTRADOS ───────────────────────────────
  cursorTrack.volume().markInterested();
  cursorTrack.volume().displayedValue().addValueObserver(function(v) { dv.cursorVol = v; });

  // Pistas del banco: volumen y pan
  for (i = 0; i < 8; i++) {
    (function(idx) {
      var track = trackBank.getItemAt(idx);
      track.volume().markInterested();
      track.volume().displayedValue().addValueObserver(function(v) { dv.trackVol[idx] = v; });
      track.pan().markInterested();
      track.pan().displayedValue().addValueObserver(function(v) { dv.trackPan[idx] = v; });
    })(i);
  }

  // Sends del cursor track
  for (i = 0; i < 8; i++) {
    (function(idx) {
      cursorTrack.getSend(idx).markInterested();
      cursorTrack.getSend(idx).displayedValue().addValueObserver(function(v) { dv.sends[idx] = v; });
    })(i);
  }

  // Macros
  for (i = 0; i < 8; i++) {
    (function(idx) {
      var param = rcKnobs.getParameter(idx);
      param.displayedValue().addValueObserver(function(v) { dv.macros[idx] = v; });
    })(i);
  }

  // Drum pads
  for (i = 0; i < 16; i++) {
    (function(idx) {
      var dp = drumPadBank.getItemAt(idx);
      dp.volume().displayedValue().addValueObserver(function(v) { dv.drumVol[idx] = v; });
      dp.pan().displayedValue().addValueObserver(function(v) { dv.drumPan[idx] = v; });
    })(i);
  }

  // Observers existentes (mantener el resto)
  cursorTrack.pan().markInterested();
  cursorTrack.arm().markInterested();
  cursorTrack.mute().markInterested();
  cursorTrack.solo().markInterested();

  for (i = 0; i < 8; i++) {
    cursorTrack.clipLauncherSlotBank().getItemAt(i).exists().markInterested();
    cursorTrack.clipLauncherSlotBank().getItemAt(i).isSelected().markInterested();
    sceneBank.getScene(i).exists().markInterested();
    trackBank.getItemAt(i).volume().markInterested();
    trackBank.getItemAt(i).pan().markInterested();
    cursorTrack.getSend(i).markInterested();
  }

  var midiIn0 = host.getMidiInPort(0);
  midiIn0.setMidiCallback(onMidiDAW);

  var midiIn1 = host.getMidiInPort(1);

  var pianoNoteInput = midiIn1.createNoteInput("KLE49 Piano",
    "90????", "80????", "A0????", "B0????", "D0????", "E0????"
  );
  pianoNoteInput.setShouldConsumeEvents(false);

  padsNoteInput = midiIn1.createNoteInput("KLE49 Pads",
    "99????", "89????"
  );
  padsNoteInput.setShouldConsumeEvents(false);
  applyPadsTranslation();

  padArp = padsNoteInput.arpeggiator();
  padArp.mode().set("all");
  padArp.usePressureToVelocity().set(true);
  padArp.shuffle().set(false);
  padArp.octaves().markInterested();
  padArp.octaves().set(0);
  padArp.isEnabled().set(false);
  padArp.rate().set(NR_RATES[nrDivIndex]);

  midiIn1.setMidiCallback(onMidiUser);

  globalGroove = host.createGroove();
  globalGroove.getShuffleAmount().markInterested();
  globalGroove.getShuffleRate().markInterested();
  globalGroove.getAccentAmount().markInterested();
  globalGroove.getAccentRate().markInterested();
  globalGroove.getAccentPhase().markInterested();

  println("=== KeyLab Essential 49 MPC v7.1 iniciado ===");
  host.showPopupNotification("KeyLab Essential 49 v7.1   +Modo DRUM activo");
}

function applyPadsTranslation() {
  var table = [];
  var i;
  for (i = 0; i < 128; i++) table[i] = i;

  if (shiftHeld || PADS_BANK !== "NOTES") {
    for (i = 0; i < PAD_NOTES.length; i++) table[PAD_NOTES[i]] = -1;
  } else {
    for (i = 0; i < PAD_NOTES.length; i++) {
      table[PAD_NOTES[i]] = PAD_NOTES[i] + drumPadOffset;
    }
  }
  padsNoteInput.setKeyTranslationTable(table);
}

// ════════════════════════════════════════════════════════════════════════
//  MIDI CALLBACKS
// ════════════════════════════════════════════════════════════════════════
function onMidiDAW(status, data1, data2) {
  var type    = status & 0xF0;
  var channel = status & 0x0F;

  if (type === 0xE0) { handleFader(channel, (data2 << 7) | data1); return; }
  if (type === 0xB0) { handleCC(data1, data2); return; }
  if (type === 0x90 && data2 > 0) { handleDawButton(data1, true);  return; }
  if (type === 0x80 || (type === 0x90 && data2 === 0)) { handleDawButton(data1, false); return; }
}

function onMidiUser(status, data1, data2) {
  var type    = status & 0xF0;
  var channel = status & 0x0F;

  if (type === 0x90 && channel === PAD_CH && data2 > 0) {

    if (shiftHeld && data1 === 39) {
      grooveEnabled = !grooveEnabled;
      if (!grooveEnabled) {
        grooveSavedShuffle = globalGroove.getShuffleAmount().get();
        grooveSavedAccent  = globalGroove.getAccentAmount().get();
        globalGroove.getShuffleAmount().setImmediately(0);
        globalGroove.getAccentAmount().setImmediately(0);
      } else {
        globalGroove.getShuffleAmount().setImmediately(grooveSavedShuffle);
        globalGroove.getAccentAmount().setImmediately(grooveSavedAccent);
      }
      host.showPopupNotification("Groove Global: " + (grooveEnabled ? "ON  Shuffle=" + Math.round(grooveSavedShuffle * 100) + "%" : "OFF"));
      stopUsedAsShift = true;
      return;
    }

    if (shiftHeld && data1 === 43) {
      handleTapTempo();
      stopUsedAsShift = true;
      return;
    }

    if (shiftHeld && data1 === 41) {
      grooveShuffleRateIdx = (grooveShuffleRateIdx + 1) % SHUFFLE_RATE_NAMES.length;
      globalGroove.getShuffleRate().setImmediately(SHUFFLE_RATE_VALS[grooveShuffleRateIdx]);
      host.showPopupNotification("Groove Shuffle Rate: " + SHUFFLE_RATE_NAMES[grooveShuffleRateIdx]);
      stopUsedAsShift = true;
      return;
    }

    if (shiftHeld && data1 === 42) {
      grooveAccentRateIdx = (grooveAccentRateIdx + 1) % ACCENT_RATE_NAMES.length;
      globalGroove.getAccentRate().setImmediately(ACCENT_RATE_VALS[grooveAccentRateIdx]);
      host.showPopupNotification("Groove Accent Rate: " + ACCENT_RATE_NAMES[grooveAccentRateIdx]);
      stopUsedAsShift = true;
      return;
    }

    if (shiftHeld && data1 === 37) {
      drumPadOffset = (drumPadOffset === 0) ? 8 : 0;
      applyPadsTranslation();
      var bankStr = (drumPadOffset === 0 ? "1-8" : "9-16");
      var msg = "Pads: Celdas " + bankStr;
      if (CTRL_MODE === "DRUM") msg += "  |  Knobs/Faders → " + bankStr;
      host.showPopupNotification(msg);
      stopUsedAsShift = true;
      return;
    }

    if (PADS_BANK !== "NOTES") {
      handlePadAction(data1);
    }
  }
}

// ════════════════════════════════════════════════════════════════════════
//  FADERS
// ════════════════════════════════════════════════════════════════════════
function handleFader(pbCh, pbVal) {
  if (pbCh === FADER9_PB_CH) {
    cursorTrack.volume().set(pbVal, 16384);
    host.showPopupNotification("Inst. Vol: " + dv.cursorVol);
    return;
  }
  if (pbCh > 7) return;
  switch (CTRL_MODE) {
    case "DEVICE":
      rcFaders.getParameter(pbCh).set(pbVal, 16384);
      // Los faders en DEVICE controlan parámetros; no tenemos un texto estándar, pero podemos mostrar "Fader X"
      // O si se quiere, se puede usar el nombre del parámetro, pero no tenemos observer. Dejamos solo indicación.
      break;
    case "MIXER":
      trackBank.getItemAt(pbCh).volume().set(pbVal, 16384);
      host.showPopupNotification("Track " + (pbCh+1) + " Vol: " + (dv.trackVol[pbCh] || ""));
      break;
    case "SENDS":
      cursorTrack.getSend(pbCh).set(pbVal, 16384);
      host.showPopupNotification("Send " + (pbCh+1) + ": " + (dv.sends[pbCh] || ""));
      break;
    case "DRUM":
      var dfIdx = pbCh + drumPadOffset;
      if (dfIdx < 16 && drumPadBank.getItemAt(dfIdx).exists().get()) {
        drumPadBank.getItemAt(dfIdx).volume().set(pbVal, 16384);
        host.showPopupNotification("Pad " + (dfIdx+1) + " Vol: " + (dv.drumVol[dfIdx] || ""));
      }
      break;
  }
}

// ════════════════════════════════════════════════════════════════════════
//  CC — KNOBS
// ════════════════════════════════════════════════════════════════════════
function handleCC(cc, val) {
  if (shiftHeld) stopUsedAsShift = true;

  if (shiftHeld) {
    if (cc === KNOB_CC[5]) {
      var incPhase = 64 - val;
      if (incPhase === 0) return;
      if (incPhase >  MAX_KNOB_STEP) incPhase =  MAX_KNOB_STEP;
      if (incPhase < -MAX_KNOB_STEP) incPhase = -MAX_KNOB_STEP;
      incPhase *= KNOB_SENSITIVITY;
      globalGroove.getAccentPhase().inc(incPhase, 128);
      host.showPopupNotification("Groove Phase: " + Math.round(globalGroove.getAccentPhase().get() * 100) + "%");
      return;
    }
    if (cc === KNOB_CC[6]) {
      var incShuffle = 64 - val;
      if (incShuffle === 0) return;
      if (incShuffle >  MAX_KNOB_STEP) incShuffle =  MAX_KNOB_STEP;
      if (incShuffle < -MAX_KNOB_STEP) incShuffle = -MAX_KNOB_STEP;
      incShuffle *= KNOB_SENSITIVITY;
      globalGroove.getShuffleAmount().inc(incShuffle, 128);
      host.showPopupNotification("Groove Shuffle: " + Math.round(globalGroove.getShuffleAmount().get() * 100) + "%");
      return;
    }
    if (cc === KNOB_CC[7]) {
      var incAccent = 64 - val;
      if (incAccent === 0) return;
      if (incAccent >  MAX_KNOB_STEP) incAccent =  MAX_KNOB_STEP;
      if (incAccent < -MAX_KNOB_STEP) incAccent = -MAX_KNOB_STEP;
      incAccent *= KNOB_SENSITIVITY;
      globalGroove.getAccentAmount().inc(incAccent, 128);
      host.showPopupNotification("Groove Accent: " + Math.round(globalGroove.getAccentAmount().get() * 100) + "%");
      return;
    }
  }
  var i, increment;

  if (cc === ENCODER_CC) {
    increment = (val > 64) ? (val - 128) : val;
    if (increment === 0) return;
    handleEncoder(increment);
    return;
  }

  if (cc === CC_KNOB9) {
    cursorTrack.pan().set(val, 128);
    // No hay observer para cursor track pan, pero podemos agregarlo si se desea. Por ahora sin popup.
    return;
  }

  for (i = 0; i < 8; i++) {
    if (cc === KNOB_CC[i]) {
      increment = 64 - val;
      if (increment === 0) return;
      if (increment >  MAX_KNOB_STEP) increment =  MAX_KNOB_STEP;
      if (increment < -MAX_KNOB_STEP) increment = -MAX_KNOB_STEP;
      increment *= KNOB_SENSITIVITY;
      switch (CTRL_MODE) {
        case "DEVICE":
        case "SENDS":
          rcKnobs.getParameter(i).value().inc(increment, 128);
          host.showPopupNotification("Macro " + (i+1) + ": " + (dv.macros[i] || ""));
          break;
        case "MIXER":
          trackBank.getItemAt(i).pan().value().inc(increment, 128);
          host.showPopupNotification("Track " + (i+1) + " Pan: " + (dv.trackPan[i] || ""));
          break;
        case "DRUM":
          if (i === 7) {
            transport.tempo().inc(increment, 500);
            var bpm = Math.round(20 + transport.tempo().get() * 646);
            host.showPopupNotification("Tempo: " + bpm + " BPM");
          } else {
            var dkIdx = i + drumPadOffset;
            if (dkIdx < 16 && drumPadBank.getItemAt(dkIdx).exists().get()) {
              drumPadBank.getItemAt(dkIdx).pan().value().inc(increment, 128);
              host.showPopupNotification("Pad " + (dkIdx+1) + " Pan: " + (dv.drumPan[dkIdx] || ""));
            }
          }
          break;
      }
      return;
    }
  }
}

function handleEncoder(signedInc) {
  var goNext = signedInc > 0;
  if (browserOpen) {
    if      (browserColIdx === 0) { goNext ? browserCursorResults.selectNext()  : browserCursorResults.selectPrevious(); }
    else if (browserColIdx === 1) { goNext ? browserCursorCategory.selectNext() : browserCursorCategory.selectPrevious(); }
    else                          { goNext ? browserCursorCreator.selectNext()  : browserCursorCreator.selectPrevious(); }
  } else {
    goNext ? cursorTrack.selectNext() : cursorTrack.selectPrevious();
  }
}

// ════════════════════════════════════════════════════════════════════════
//  TAP TEMPO
// ════════════════════════════════════════════════════════════════════════
function handleTapTempo() {
  var now = Date.now();
  var fresh = [];
  for (var t = 0; t < tapTimestamps.length; t++) {
    if (now - tapTimestamps[t] < TAP_MAX_INTERVAL_MS) fresh.push(tapTimestamps[t]);
  }
  fresh.push(now);
  tapTimestamps = fresh;

  transport.tapTempo();

  if (tapTimestamps.length >= 2) {
    var intervals = [];
    for (var k = 1; k < tapTimestamps.length; k++) {
      intervals.push(tapTimestamps[k] - tapTimestamps[k - 1]);
    }
    var sum = 0;
    for (var m = 0; m < intervals.length; m++) sum += intervals[m];
    var avgMs = sum / intervals.length;
    var bpm   = Math.round(60000 / avgMs);
    host.showPopupNotification("Tap Tempo — " + bpm + " BPM");
  } else {
    host.showPopupNotification("Tap Tempo — tocando...");
  }
}

// ════════════════════════════════════════════════════════════════════════
//  CUANTIZACIÓN RÁPIDA
// ════════════════════════════════════════════════════════════════════════
function quantizeActiveClip(amount) {
  var found = false;
  for (var i = 0; i < 8; i++) {
    var s = cursorTrack.clipLauncherSlotBank().getItemAt(i);
    if (s.isSelected().get()) {
      found = true;
      break;
    }
  }
  if (!found) {
    cursorTrack.clipLauncherSlotBank().getItemAt(0).select();
  }
  cursorClip.quantize(amount);
  var pct = Math.round(amount * 100);
  host.showPopupNotification("Quantize " + pct + "% aplicado");
}

// ════════════════════════════════════════════════════════════════════════
//  BOTONES DAW
// ════════════════════════════════════════════════════════════════════════
function handleDawButton(note, pressed) {

  if (note === NOTE_STOP) {
    if (pressed) {
      shiftHeld       = true;
      stopUsedAsShift = false;
      applyPadsTranslation();
      host.showPopupNotification("Shift activado");
    } else {
      shiftHeld = false;
      applyPadsTranslation();
      if (!stopUsedAsShift) transport.stop();
    }
    return;
  }
  if (!pressed) return;

  // ── SHIFT + RWD ──────────────────────────────────────────────────────
  if (shiftHeld && note === NOTE_RWD) {
    cycleCtrlMode();
    stopUsedAsShift = true;
    return;
  }

  // ── SHIFT + FFW ──────────────────────────────────────────────────────
  if (shiftHeld && note === NOTE_FFW) {
    if (CTRL_MODE === "DRUM") {
      nrDivIndex = (nrDivIndex + 1) % NR_DIV_NAMES.length;
      padArp.octaves().set(0);
      padArp.rate().set(NR_RATES[nrDivIndex]);
      host.showPopupNotification("Note Repeat div: " + NR_DIV_NAMES[nrDivIndex]);
    } else {
      if (focusMode === "below") {
        focusMode = "above";
        application.focusPanelAbove();
        host.showPopupNotification("Foco: Lanzadera de clips");
      } else {
        focusMode = "below";
        application.focusPanelBelow();
        host.showPopupNotification("Foco: Panel inferior");
      }
    }
    stopUsedAsShift = true;
    return;
  }

  // ── SHIFT + METRO ────────────────────────────────────────────────────
  if (shiftHeld && note === NOTE_METRO) {
    if (CTRL_MODE === "DRUM") {
      quantizeActiveClip(QUANTIZE_AMOUNT_STRICT);
    } else {
      setPadsBank("SCENES");
    }
    stopUsedAsShift = true;
    return;
  }

  // ── SHIFT + PUNCH ────────────────────────────────────────────────────
  if (shiftHeld && note === NOTE_PUNCH) {
    if (CTRL_MODE === "DRUM") {
      quantizeActiveClip(QUANTIZE_AMOUNT_GROOVE);
    } else {
      setPadsBank("CLIPS");
    }
    stopUsedAsShift = true;
    return;
  }

  // ── CATCHAR ──────────────────────────────────────────────────────────
  if (note === NOTE_CATCHAR) {
    if (browserOpen) {
      browserColIdx = (browserColIdx + 1) % 3;
      var colNames = ["Resultados", "Categoría", "Creador"];
      host.showPopupNotification("Browser encoder: " + colNames[browserColIdx]);
    }
    return;
  }

  // ── PRESET / ENC_CLICK ───────────────────────────────────────────────
  if (note === NOTE_PRESET || note === NOTE_ENC_CLICK) {
    if (browserOpen) browser.commit();
    else cursorDevice.browseToReplaceDevice();
    return;
  }

  // ── ◄ / ► (invertido respecto al Shift) ──────────────────────────────
  if (note === NOTE_ENC_LEFT || note === NOTE_ENC_RIGHT) {
    if (!shiftHeld) {
      // Sin Shift
      if (browserOpen) {
        if (note === NOTE_ENC_LEFT) browser.cancel();
        else browser.commit();
      } else {
        if (note === NOTE_ENC_LEFT) {
          rcKnobs.selectPreviousPage(true);
          rcFaders.selectPreviousPage(true);
          host.showPopupNotification("Página RC anterior");
        } else {
          rcKnobs.selectNextPage(true);
          rcFaders.selectNextPage(true);
          host.showPopupNotification("Página RC siguiente");
        }
      }
    } else {
      // Con Shift
      if (panelLayout === "ARRANGE") {
        if (note === NOTE_ENC_LEFT) application.arrowKeyLeft();
        else application.arrowKeyRight();
      } else {
        if (note === NOTE_ENC_LEFT) {
          cursorDevice.selectPrevious();
          host.showPopupNotification("Dispositivo anterior");
        } else {
          cursorDevice.selectNext();
          host.showPopupNotification("Dispositivo siguiente");
        }
      }
      stopUsedAsShift = true;
    }
    return;
  }

  if (shiftHeld) stopUsedAsShift = true;

  switch (note) {
    case NOTE_RWD:
      if (!shiftHeld) transport.rewind();
      return;

    case NOTE_FFW:
      if (!shiftHeld) {
        if (CTRL_MODE === "DRUM") {
          isNoteRepeatOn = !isNoteRepeatOn;
          if (isNoteRepeatOn) {
            padArp.mode().set("all");
            padArp.shuffle().set(false);
            padArp.octaves().set(0);
            padArp.rate().set(NR_RATES[nrDivIndex]);
          }
          padArp.isEnabled().set(isNoteRepeatOn);
          if (isNoteRepeatOn) {
            host.scheduleTask(function() { padArp.octaves().set(0); }, [], 80);
          }
          host.showPopupNotification("Note Repeat: " + (isNoteRepeatOn ? "ON" : "OFF"));
        } else {
          transport.fastForward();
        }
      }
      return;

    case NOTE_PLAY:
      if (shiftHeld) {
        transport.isClipLauncherOverdubEnabled().toggle();
        host.showPopupNotification("Launcher Overdub");
      } else transport.play();
      return;

    case NOTE_REC:
      if (shiftHeld) {
        cursorTrack.arm().toggle();
        host.showPopupNotification("Arm: toggle");
      } else transport.record();
      return;

    case NOTE_LOOP:
      if (shiftHeld) {
        if (panelLayout === "ARRANGE") {
          application.setPanelLayout("MIX");
          host.showPopupNotification("Vista: Mixer");
        } else if (panelLayout === "MIX") {
          application.setPanelLayout("EDIT");
          host.showPopupNotification("Vista: Editor");
        } else {
          application.setPanelLayout("ARRANGE");
          host.showPopupNotification("Vista: Arrangement");
        }
      } else {
        transport.isArrangerLoopEnabled().toggle();
        host.showPopupNotification("Loop: toggle");
      }
      return;

    case NOTE_METRO:
      if (!shiftHeld) {
        transport.isMetronomeEnabled().toggle();
        host.showPopupNotification("Metrónomo: toggle");
      }
      return;

    case NOTE_PUNCH:
      if (!shiftHeld) {
        transport.isArrangerOverdubEnabled().toggle();
        host.showPopupNotification("Overdub: toggle");
      }
      return;

    case NOTE_SAVE:
      if (shiftHeld) {
        cursorTrack.solo().toggle();
        host.showPopupNotification("Solo: toggle");
      } else if (CTRL_MODE === "DRUM") {
        var allMuted = drumPadBank.getItemAt(0).mute().get();
        for (var dm = 0; dm < 8; dm++) {
          var realIdx = dm + drumPadOffset;
          if (drumPadBank.getItemAt(realIdx).exists().get()) {
            drumPadBank.getItemAt(realIdx).mute().set(!allMuted);
          }
        }
        host.showPopupNotification("DRUM: Mute todos los pads " + (allMuted ? "OFF" : "ON"));
      } else {
        cursorTrack.mute().toggle();
        host.showPopupNotification("Mute: toggle");
      }
      return;

    case NOTE_UNDO:
      if (shiftHeld) {
        application.redo();
        host.showPopupNotification("Redo");
      } else if (CTRL_MODE === "DRUM") {
        application.undo();
        host.showPopupNotification("DRUM: Undo último paso");
      } else {
        application.undo();
        host.showPopupNotification("Undo");
      }
      return;
  }
}

// ════════════════════════════════════════════════════════════════════════
//  PADS (CLIPS / SCENES)
// ════════════════════════════════════════════════════════════════════════
function handlePadAction(note) {
  var i = arrayIndexOf(PAD_NOTES, note);
  if (i === -1) return;
  if (PADS_BANK === "CLIPS") {
    var slot = cursorTrack.clipLauncherSlotBank().getItemAt(i);
    if (!slot.exists().get()) { slot.createEmptyClip(2); host.showPopupNotification("Clip " + (i+1) + " creado"); }
    else slot.launch();
  } else if (PADS_BANK === "SCENES") {
    var scene = sceneBank.getScene(i);
    if (scene.exists().get()) scene.launch();
    else host.showPopupNotification("Escena " + (i+1) + " vacía");
  }
}

function setPadsBank(newBank) {
  PADS_BANK = (PADS_BANK === newBank) ? "NOTES" : newBank;
  applyPadsTranslation();
  var labels = { NOTES: "Pads: NOTAS", CLIPS: "Pads: CLIPS", SCENES: "Pads: ESCENAS" };
  host.showPopupNotification(labels[PADS_BANK] || PADS_BANK);
}

function cycleCtrlMode() {
  var modes  = ["DEVICE", "MIXER", "SENDS", "DRUM"];
  var labels = {
    DEVICE: "DEVICE   Knobs=Macros  Faders=ADSR",
    MIXER:  "MIXER    Knobs=Pan     Faders=Vol",
    SENDS:  "SENDS    Knobs=Macros  Faders=Sends",
    DRUM:   "DRUM     K1-7=Pan pad  K8=Tempo  Faders=Vol pad"
  };
  var idx = arrayIndexOf(modes, CTRL_MODE);
  CTRL_MODE = modes[(idx + 1) % modes.length];
  host.showPopupNotification(labels[CTRL_MODE]);
}

function arrayIndexOf(arr, val) {
  for (var j = 0; j < arr.length; j++) if (arr[j] === val) return j;
  return -1;
}

function onSysex(data) {}
function flush() {}
function exit() { host.showPopupNotification("KeyLab Essential 49 MPC v7.1 desconectado"); }
