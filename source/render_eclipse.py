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
SECONDS = 7.8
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

    pad = np.sin(np.pi * np.clip(t/7.62, 0, 1))**1.3
    for frequency, gain, pan in [(55,.087,-.08),(82.41,.056,.23),(110,.038,-.35),(164.81,.026,.48),(207.65,.020,-.50)]:
        tone = np.sin(2*np.pi*frequency*t+.65*np.sin(t*(1.1+frequency*.006)))
        add(gain*pad*tone, pan)

    hit(.09, 44, .24)
    bell(.75, 659.25, .079, .38, 4.9)
    sweep(.91, 1.58, .24, -1, 74)
    hit(1.42, 46, .39)
    bell(1.50, 329.63, .059, -.45, 1.7)
    sweep(1.57, 2.41, .12, 1, 89)
    sweep(2.62, 3.39, .083, -1, 118)
    bell(3.38, 493.88, .047, -.3, 3.9)
    sweep(3.20, 4.50, .28, 1, 143)
    hit(4.51, 51, .32, -.19)
    sweep(4.50, 5.38, .22, -1, 109)
    hit(5.30, 53, .22)
    bell(5.36, 440, .088, -.34, 2.2)
    bell(5.54, 659.25, .065, .34, 2.1)
    bell(5.93, 880, .077, .05, 2.6)
    bell(6.19, 329.63, .055, -.2, 1.8)
    sweep(5.75, 6.79, .09, 1, 78)

    edge_fade = np.clip(t/.025, 0, 1) * np.clip((7.6-t)/.42, 0, 1)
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
        for unit, name in enumerate(("portrait", "pilot", "eclipse", "palmShot")):
            with Image.open(ROOT / "art" / (name + ".png")) as image:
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
        times = (.70, 1.51, 2.26, 3.13, 4.26, 4.74, 5.89, 6.60)
        width, height = self.size
        sheet = Image.new("RGB",(width*2, height*4),(4,4,7))
        for i, second in enumerate(times):
            frame = Image.frombytes("RGB", self.size, self.frame(second))
            frame = frame.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            sheet.paste(frame, (i%2*width, i//2*height))
        sheet.save(folder / "shots-final.jpg", quality=91)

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
