"""
cues.py -- reads ../timeline.json and exposes cue times to the generators.

All sync points of the soundtrack come from here, so nudging a "t" (or
"thunder_at") in the JSON and re-running make_soundtrack.py re-syncs the audio.

Times written inside a cue's "what" text (e.g. "THE ROAR ... 33.0-35.2,
peak at 33.6") are parsed too.  If the text contains a range "a-b" whose start
is close to the cue's own "t", every number in that text is treated as
relative to "t" (so moving "t" moves the whole range); otherwise the numbers
are used as absolute times.
"""
from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field

HERE = os.path.dirname(os.path.abspath(__file__))
TIMELINE_PATH = os.path.normpath(os.path.join(HERE, "..", "timeline.json"))

_NUM = re.compile(r"(?<![\d.])(\d+\.\d+)(?![\d.])")
_RANGE = re.compile(r"(\d+\.\d+)\s*[-–]\s*(\d+\.\d+)")


@dataclass
class Cue:
    t: float
    type: str
    what: str
    raw: dict = field(default_factory=dict)

    def _shift(self):
        m = _RANGE.search(self.what)
        if m and abs(float(m.group(1)) - self.t) < 0.75:
            return self.t - float(m.group(1))
        return 0.0

    def text_times(self):
        """Times mentioned in the description (see module doc)."""
        sh = self._shift()
        return [float(v) + sh for v in _NUM.findall(self.what)]

    def span(self, default_dur):
        """(start, end) from an 'a-b' range in the text, else (t, t+default)."""
        m = _RANGE.search(self.what)
        if m:
            sh = self._shift()
            a, b = float(m.group(1)) + sh, float(m.group(2)) + sh
            if b > a:
                return a, b
        return self.t, self.t + default_dur

    @property
    def thunder_at(self):
        return float(self.raw.get("thunder_at", self.t))

    @property
    def thunder(self):
        return str(self.raw.get("thunder", ""))

    def has(self, *words):
        w = (self.what + " " + self.thunder).lower()
        return any(x.lower() in w for x in words)


class Timeline:
    def __init__(self, path: str = TIMELINE_PATH):
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        self.path = path
        self.title = data.get("title", "")
        self.duration = float(data.get("duration", 60.0))
        self.shots = data.get("shots", [])
        self.cues = sorted(
            (Cue(float(c["t"]), str(c["type"]), str(c.get("what", "")), c) for c in data["cues"]),
            key=lambda c: c.t)

    # -- lookup helpers ----------------------------------------------------
    def all(self, ctype: str):
        return [c for c in self.cues if c.type == ctype]

    def find(self, ctype: str, *words, default=None):
        """First cue of `ctype` whose text contains any of `words`."""
        for c in self.cues:
            if c.type == ctype and (not words or c.has(*words)):
                return c
        return default

    def time(self, ctype: str, *words, default: float):
        c = self.find(ctype, *words)
        return c.t if c is not None else default

    # -- derived anchors used throughout the score / mix ---------------------
    def anchors(self) -> dict:
        """Named sync points (seconds). Fallback values only matter if a cue
        is removed from the JSON."""
        a = {}
        a["drone"] = self.time("music", "drone", default=0.0)
        a["swell"] = self.time("music", "swell", "rising shimmer", default=16.2)
        a["perc_in"] = self.time("music", "percussion enters", default=24.0)
        a["riser"] = self.time("music", "riser", default=29.4)
        a["hit"] = self.time("music", "orchestral hit", default=30.0)
        a["drive"] = self.time("music", "drives", "doubles", default=39.2)
        a["sky"] = self.time("music", "breakthrough", "above the clouds", default=45.0)
        a["climax"] = self.time("music", "climax", default=52.0)
        a["final"] = self.time("music", "final chord", default=57.0)
        a["eye"] = self.time("eye_open", default=17.5)
        a["flare"] = self.time("flare", default=55.5)
        a["title"] = self.time("title", default=57.5)
        a["end"] = self.time("end", default=self.duration)
        end_cue = self.find("end")
        tt = end_cue.text_times() if end_cue else []
        a["silence"] = min(tt[0], a["end"] - 0.05) if tt else a["end"] - 0.1

        a["interior"] = self.time("transition", "interior", default=11.0)
        a["exterior"] = self.time("transition", "exterior", default=35.0)
        a["aerial"] = self.time("transition", "aerial", default=41.0)
        clouds = self.find("transition", "clouds")
        a["clouds"] = clouds.t if clouds else 44.3
        tt = clouds.text_times() if clouds else []
        a["storm_end"] = tt[0] if tt and tt[0] > a["clouds"] else a["clouds"] + 1.0
        a["storm_start"] = self.time("ambience_start", "storm", default=0.0)
        a["sky_amb"] = self.time("ambience_start", "high-altitude", "airy", default=a["sky"])

        roar = self.find("roar")
        if roar is not None:
            s, e = roar.span(2.2)
            tt = roar.text_times()
            peak = [v for v in tt if s < v < e]
            a["roar"], a["roar_end"] = s, e
            a["roar_peak"] = peak[0] if peak else s + 0.6
        else:
            a["roar"], a["roar_end"], a["roar_peak"] = 33.0, 35.2, 33.6
        return a


if __name__ == "__main__":  # quick inspection
    tl = Timeline()
    for k, v in tl.anchors().items():
        print(f"{k:12s} {v:7.2f}")
    for c in tl.cues:
        print(f"{c.t:6.2f} {c.type:13s} span={c.span(1.0)} text={c.text_times()}")
