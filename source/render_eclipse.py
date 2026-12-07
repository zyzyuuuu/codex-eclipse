"""Render the local Eclipse film and its original stereo sound design."""
import argparse
import math
import subprocess
import wave
from pathlib import Path

import moderngl
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
FPS = 48
SECONDS = 9.85
RATE = 48000


def soundtrack(path):
    t = np.arange(round(SECONDS * RATE)) / RATE
    mix = np.zeros((t.size, 2))
    rng = np.random.default_rng(630317)
    white = rng.uniform(-1, 1, t.size)
    grain = np.convolve(white, np.hanning(17) / 8, mode="same")
    air = white - 0.72 * np.roll(white, 1)

    def add(signal, pan):
        pan = np.clip(pan, -1, 1)
        mix[:, 0] += signal * np.sqrt((1 - pan) / 2)
        mix[:, 1] += signal * np.sqrt((1 + pan) / 2)

    def hit(at, freq, weight, pan=0):
        x = np.maximum(0, t - at)
        envelope = (1 - np.exp(-x * 115)) * np.exp(-x * 5.2)
        phase = 2 * np.pi * (freq * x + 30 * (1 - np.exp(-x * 12)) / 12)
        add(weight * envelope * (np.sin(phase) + .22 * grain), pan)

    def sweep(start, end, weight, direction, pitch):
        x = np.clip((t - start) / (end - start), 0, 1)
        envelope = np.sin(np.pi * x)**2.0
        phase = 2*np.pi*(pitch*(t-start)+pitch*1.7*(end-start)*x*x)
        layer = .55 * grain + .14 * air + .31 * np.sin(phase)
        add(layer * envelope * weight, direction * (2*x - 1) * .69)

    def bell(at, fundamental, weight, pan, decay):
        x = np.maximum(0, t-at)
        body = (np.sin(2*np.pi*fundamental*x) +
                .24*np.sin(2*np.pi*fundamental*2.02*x + .4) +
                .094*np.sin(2*np.pi*fundamental*4.11*x))
        add(weight * (1-np.exp(-x*105)) * np.exp(-x*decay) * body, pan)

    body = np.sin(np.pi * np.clip(t/9.65, 0, 1))**1.7
    orbital = np.clip((t - 1.02) / 4.23, 0, 1)
    for frequency, gain, pan in [(48.99,.11,-.08),(73.42,.063,.22),(97.99,.035,-.34),(146.83,.026,.48),(174.61,.017,-.48)]:
        tone = np.sin(2*np.pi*frequency*t+.63*np.sin(t*(1.1+frequency*.008)))
        add(gain*body*tone, pan)

    hit(.10,45,.20)
    bell(.64,587.33,.071,.40,4.7)
    sweep(.65,1.22,.23,-1,79)
    hit(1.02,48,.32)
    pan_orbit=.82*np.sin(orbital*2*np.pi)
    band=(np.sin(2*np.pi*(28*t+7*np.sin(orbital*np.pi)))+.44*grain)
    add(band*.094*np.sin(np.pi*orbital)**.9,pan_orbit)
    sweep(1.45,2.31,.178,-1,102)
    sweep(2.18,3.28,.153,1,98)
    hit(3.03,41,.19)
    sweep(3.12,4.19,.175,-1,82)
    sweep(4.13,5.31,.238,1,113)
    hit(5.28,37,.32,-.30)
    bell(5.50,311.13,.056,-.29,2.6)
    bell(5.86,466.16,.046,-.24,3.0)
    sweep(5.53,7.25,.23,1,156)
    spin=np.clip((t-6.15)/2.35,0,1)
    fall=np.clip((8.43-t)/.48,0,1)
    swirl=np.sin(2*np.pi*(48*t + 98*spin**2.3))
    add(swirl*.19*np.sin(np.pi*spin)**.9*fall, .48*np.sin(spin*5*np.pi))
    sweep(6.77,8.40,.28,-1,194)
    hit(8.26,32,.37)
    bell(8.64,392.,.034,.04,3.1)
    bell(8.79,587.33,.041,-.28,2.5)
    bell(9.03,783.99,.030,.26,2.2)

    edge_fade = np.clip(t/.025, 0, 1) * np.clip((9.76-t)/.48, 0, 1)
    mix *= edge_fade[:,None]
    mix *= .68 / np.max(np.abs(mix))
    with wave.open(str(path), "wb") as audio:
        audio.setnchannels(2)
        audio.setsampwidth(2)
        audio.setframerate(RATE)
        audio.writeframes((mix * 32767).astype("<i2").tobytes())


class Film:
    def __init__(self, size):
        self.size = size
        self.context = moderngl.create_standalone_context()
        self.program = self.context.program(
            vertex_shader="""#version 330
            void main() {
                vec2 corners[3] = vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));
                gl_Position = vec4(corners[gl_VertexID],0,1);
            }""",
            fragment_shader=(ROOT / "source" / "eclipse.frag").read_text(encoding="utf-8"),
        )
        self.quad = self.context.vertex_array(self.program, [])
        self.framebuffer = self.context.simple_framebuffer(size, components=4)
        self.framebuffer.use()
        self.program["resolution"] = tuple(map(float,size))
        self.layers = []
        layers = {
            "portrait": "portrait",
            "pilot": "pilot",
            "pilotLeft": "pilot-left",
            "pilotBack": "pilot-back",
            "pilotRight": "pilot-right",
            "eclipse": "eclipse",
            "palmShot": "palmShot",
        }
        for unit, (name, asset) in enumerate(layers.items()):
            with Image.open(ROOT / "art" / (asset + ".png")) as image:
                image = image.convert("RGBA")
                texture = self.context.texture(image.size, 4, image.tobytes())
            texture.repeat_x = False
            texture.repeat_y = False
            texture.filter = (moderngl.LINEAR, moderngl.LINEAR)
            texture.use(unit)
            self.program[name] = unit
            self.layers.append(texture)
        print(self.context.info["GL_RENDERER"], flush=True)

    def frame(self, second):
        self.program["time"] = second
        self.quad.render(vertices=3)
        return self.framebuffer.read(components=3, alignment=1)

    def review(self, folder):
        times = (.62, 1.36, 2.20, 3.12, 4.12, 5.11, 5.84, 6.82, 7.65, 8.24)
        width, height = self.size
        sheet = Image.new("RGB",(width*2, height*5),(4,4,7))
        for i, second in enumerate(times):
            frame = Image.frombytes("RGB", self.size, self.frame(second))
            frame = frame.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            sheet.paste(frame, (i%2*width, i//2*height))
        sheet.save(folder / "orbit-shots.jpg", quality=91)

    def encode(self, ffmpeg, output, audio):
        cmd = [str(ffmpeg), "-n", "-hide_banner", "-loglevel", "error", "-f", "rawvideo",
               "-pix_fmt", "rgb24", "-s", f"{self.size[0]}x{self.size[1]}",
               "-r", str(FPS), "-i", "pipe:0", "-i", str(audio), "-vf", "vflip",
               "-c:v", "libx264", "-crf", "17", "-preset", "veryfast",
               "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
               "-movflags", "+faststart", "-shortest", str(output)]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            assert encoder.stdin is not None
            try:
                for number in range(math.ceil(SECONDS * FPS)):
                    encoder.stdin.write(self.frame(number/FPS))
                    if number % 72 == 0:
                        print(f"Frame {number}/{math.ceil(SECONDS*FPS)}", flush=True)
            finally:
                encoder.stdin.close()
            if encoder.wait() != 0:
                raise RuntimeError("FFmpeg did not encode the film")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--ffmpeg", type=Path)
    parser.add_argument("--review", action="store_true")
    args = parser.parse_args()
    if args.review:
        Film((544,306)).review(args.work)
    else:
        if not args.ffmpeg:
            parser.error("--ffmpeg is required to encode video")
        audio = args.work / "eclipse-score.wav"
        soundtrack(audio)
        Film((1920,1080)).encode(args.ffmpeg, ROOT / "eclipse-intro.mp4", audio)


if __name__ == "__main__":
    main()
