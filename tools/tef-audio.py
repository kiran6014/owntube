#!/usr/bin/env python3
"""Speaks the listening tests of public/js/tef-bank/ and writes one MP3 per recording.

    pip install piper-tts           (and node and ffmpeg on the PATH)
    python tools/tef-audio.py VOICES listening-1 [listening-2 ...] [--only 5,6]

VOICES is a folder with these Piper voices, each as <name>.onnx and <name>.onnx.json
(also in subfolders; https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models has them):
    fr_FR-siwis-medium, fr_FR-upmc-medium, fr_FR-tom-medium
Writes public/audio/tef/<test>/<number of the recording>.mp3, counted from 1.
Run it again for a recording (--only) after changing its text.
"""
import argparse
import json
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig

ROOT = Path(__file__).resolve().parent.parent
RATE = 22050
# Who speaks: voice, speaker, and how much slower than the voice's own pace (they all speak fast).
CAST = {
    'F1': ('fr_FR-siwis-medium', None, 1.15),
    'F2': ('fr_FR-upmc-medium', 0, 1.18),
    'M1': ('fr_FR-upmc-medium', 1, 1.18),
    'M2': ('fr_FR-tom-medium', None, 1.0),
}
PACE = {'A': 1.08, 'B': 1.05, 'C': 1.0, 'D': 1.0}  # the easier parts are a little slower
TURN = 0.45  # seconds between two speakers
SENTENCE = 0.32  # and between two sentences


def tone(freqs, seconds, level=0.12):
    t = np.arange(int(RATE * seconds)) / RATE
    fade = np.minimum(1, np.minimum(t, seconds - t) / 0.02)
    return level * fade * sum(np.sin(2 * np.pi * f * t) for f in freqs) / len(freqs)


def silence(seconds):
    return np.zeros(int(RATE * seconds))


def opening(title):
    """A chime before an announcement, the beep of an answering machine."""
    if title == 'Annonce':
        return [tone([659], 0.35), tone([523], 0.5), silence(0.4)]
    if title == 'Message sur répondeur':
        return [tone([1000], 0.4), silence(0.4)]
    return []


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument('voices', type=Path)
    args.add_argument('tests', nargs='+')
    args.add_argument('--only', default='')
    args = args.parse_args()
    only = {int(n) for n in args.only.split(',') if n}
    loaded = {}

    def say(who, text, pace):
        name, speaker, slow = CAST[who]
        if name not in loaded:
            loaded[name] = PiperVoice.load(next(args.voices.rglob(f'{name}.onnx')))
        out = []
        for chunk in loaded[name].synthesize(text, SynthesisConfig(speaker_id=speaker, length_scale=slow * pace)):
            x = chunk.audio_float_array
            if chunk.sample_rate != RATE:  # a whole multiple: average neighbours
                k = chunk.sample_rate // RATE
                x = x[: len(x) // k * k].reshape(-1, k).mean(axis=1)
            out += [x, silence(SENTENCE)]
        return out[:-1]

    for test in args.tests:
        url = (ROOT / f'public/js/tef-bank/{test}.js').as_uri()
        docs = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', f'console.log(JSON.stringify((await import("{url}")).default.docs))']))
        folder = ROOT / 'public/audio/tef' / test
        folder.mkdir(parents=True, exist_ok=True)
        for n, doc in enumerate(docs, 1):
            if only and n not in only:
                continue
            title = doc.get('title', '')
            parts = opening(title)
            for who, text in doc['lines']:
                parts += [*say(who, text, PACE[doc['part']]), silence(TURN)]
            sound = np.clip(np.concatenate(parts), -1, 1)
            phone = 'highpass=f=280,lowpass=f=3600,' if title == 'Message sur répondeur' else ''
            with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
                with wave.open(tmp.name, 'wb') as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(RATE)
                    w.writeframes((sound * 32767).astype('<i2').tobytes())
                subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, '-af', f'{phone}loudnorm=I=-17:TP=-2', '-ar', str(RATE), '-ac', '1', '-b:a', '40k', folder / f'{n}.mp3'], check=True)
            print(f'{test} {n}: {len(sound) / RATE:.0f} s')


if __name__ == '__main__':
    main()
