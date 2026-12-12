# ADR-VOICE — push-to-talk in the window, global hotkeys only by explicit registration

**Status: PROPOSED. NOT ACCEPTED. No audio code exists in DESK-0 and none is proposed here.**

**Date:** 2026-12-11
**Decision owner:** the human owner.

---

## Context

The desk brief asks for voice commands: *"voice commands, fast replies"*, a mic pill that reads
**MUTED / ARMED / LISTENING**, and hold-Space-to-speak. It also says the mic state must always be visible.

Voice is the single most dangerous feature in the whole desk, and not because of the model. **A microphone that is
listening when the owner believes it is not is a betrayal**, and it is the kind that ends trust in the product
permanently. Every decision below is downstream of that sentence.

---

## Decision (proposed)

### 1. Push-to-talk, in-window, and nothing else by default

The owner holds a key **while the desk has focus**. Audio is captured only between key-down and key-up. There is no
wake word, no always-listening mode, and no continuous capture.

- **Key:** `Space` while the command line is focused; `Ctrl+Space` or a held on-screen control otherwise.
- **Release is a hard stop.** A key-up, a window blur, a focus change, or a route change all stop capture
  immediately — whichever happens first. *A recording that continues after the owner stopped holding the key is the
  failure this clause exists to prevent.*

### 2. Global hotkeys ONLY through `RegisterHotKey`, and only as toggles

A global hotkey lets the owner speak while another app has focus. That is a real convenience and a real risk.

**Permitted:** `RegisterHotKey` (Win32) to register a *fixed set* of chords. A registered hotkey is a **toggle**,
and the desk shows its state at all times.

**Forbidden, absolutely:**

- ❌ **No keyboard hooks.** No `SetWindowsHookEx`, no `WH_KEYBOARD_LL`, no `WH_KEYBOARD`. A low-level hook sees every
  keystroke on the machine — passwords, messages, everything — whether or not APEX cares about them. A product that
  installs a keylogger to get a hotkey has installed a keylogger.
- ❌ **No key remapping, no injected keystrokes, no synthetic input.** APEX must never type on the owner's behalf.
- ❌ **No global hotkey that is active by default.** Registration is an owner action with a visible result.

`RegisterHotKey` receives only the chord the owner chose and reports success or failure. It cannot read other keys.
That difference is the whole reason it is permitted and hooks are not.

### 3. Mic state is always visible

The pill is in the top bar on **every** screen, in every state, and it is never hidden by the dock, by a modal, or by
fullscreen. Three states, and no others:

| Pill | Meaning |
|---|---|
| **MUTED** | No device is open. Nothing can be captured. This is the default and the state after every release. |
| **ARMED** | A device is open and ready, but **not capturing**. |
| **LISTENING** | Capturing **right now**. Shown with a level meter that moves only while audio is arriving. |

**A pill that says MUTED while a device is open is a lie**, and the state must be derived from the actual device
state rather than from a variable that is supposed to mirror it.

### 4. Audio is memory-only

- Audio is held in **memory** for the duration of the utterance, transcribed, and **discarded**. It is not written
  to disk, not to a temp file, not to the data directory, not to a log, not to an audit record.
- **Transcripts are treated as user text** — subject to the same redaction as anything typed — and stored only as
  the owner's turn in the conversation, exactly as a typed line would be.
- **No audio may be persisted for any reason without a separate, explicit ADR.** Not for debugging, not for
  improvement, not "anonymised".

---

## What this changes in existing rules

| Existing rule | Effect |
|---|---|
| Zero runtime dependencies | **Unchanged.** Capture uses the browser's `MediaRecorder`/`AudioWorklet` inside the existing page. A native capture library would be a new dependency and a new ADR. |
| Nothing is written without the owner asking | **Reinforced.** Audio is the clearest case: it is never written at all. |
| Redaction applies to text | **Extended** to transcripts, because a transcript is text that arrived through a different door. |
| ECP is sole authority | **Unchanged.** A transcript is an *utterance*, not an authorisation. "Lockdown" spoken near a microphone must clarify exactly as "lockdown maybe" typed does. |

---

## What the owner must decide

1. **Is a global hotkey wanted at all?** The default in this ADR is **no**. It is the safer default and the simpler
   product.
2. **If yes: which chord, and is a toggle or a hold preferred?** A hold is safer; a toggle is more usable one-handed.
   *Recommendation: hold, with a maximum utterance length that ends capture automatically.*
3. **What is the maximum utterance length?** *Recommended: 30 s, then capture stops and the partial transcript is
   offered rather than silently dropped.*
4. **May the desk ask for microphone permission on first use, or must the owner arm it explicitly every session?**
   *Recommended: explicit arming. A permission prompt at startup trains people to click Allow.*

## Risks this ADR does not dissolve

- **A browser tab can lose focus mid-utterance.** The hard-stop clause handles it; the owner may lose a sentence.
- **Whisper-class models hallucinate on silence.** A transcription pipeline must never invent a command from room
  noise. *Recommended: a VAD gate (silero, ~2 MB) in front of STT, and an empty result is a valid result.*
- **The transcript is attacker-controlled text** if anything is playing in the room. It enters the same pipeline as
  typing and gets the same treatment — no more, and no less.
- **Fullscreen and the OS do not always agree about focus.** The Global flag of `RegisterHotKey` is unreliable across
  desktops; failure to register is reported, never silently ignored.

## Consequences if rejected

The desk works as a keyboard product with the pill showing MUTED permanently. **Nothing else in the design depends
on voice.** Rejection costs the owner a feature and costs the product nothing structural.
