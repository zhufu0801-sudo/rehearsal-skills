"""把连续画面（一个文件夹的图，或一段视频）打包成滚动大片网页要用的文件。

  python3 -I pack.py <网页文件夹> wide=<图片文件夹或视频> [tall=<手机专用的竖版画面>] [选项]

  --w 1600      电脑版宽度
  --q 68        画质
  --every 1     隔几张取一张
  --crop 0.8    没给 tall 时，从 wide 裁出手机版，这是裁出来的宽高比
  --cx 0.5      裁哪里：主角在画面里的横向位置，0 最左，1 最右
                主角会移动就写 0:.45,60:.3,100:.7，第 0、60、100 张之间慢慢移过去
  --double-click  再写一份能双击 index.html 直接打开的文件（体积大约多一倍）

输出 film/wide/00.webp…、film/tall/00.webp…、film-data.js。
每 16 张装进一个动图 WebP，网页边下载边拆，先到的先用，所以没下完也能从头滚到尾。
"""

import base64
import glob
import io
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from multiprocessing import Pool

from PIL import Image

PER_PACK = 16
LIMIT_MB = {"wide": 12, "tall": 8}


def list_frames(source, every):
    """图片文件夹直接用；视频先用 ffmpeg 拆成图。"""
    if os.path.isfile(source):
        folder = tempfile.mkdtemp(prefix="film-")
        pick = f"select=not(mod(n\\,{every}))"
        command = ["ffmpeg", "-v", "error", "-i", source, "-vf", pick, "-vsync", "0", "-q:v", "2"]
        subprocess.run([*command, f"{folder}/%05d.jpg"], check=True)
        return sorted(glob.glob(f"{folder}/*.jpg"))
    kinds = (".jpg", ".jpeg", ".png", ".webp")
    return sorted(f for f in glob.glob(f"{source}/*") if f.lower().endswith(kinds))[::every]


def crop_left(width, crop_width, center):
    """裁的左边界：让主角尽量在正中间，碰到边就停。"""
    return min(max(0, round(width * center - crop_width / 2)), width - crop_width)


def convert(job):
    source, target, max_width, quality, ratio, center = job
    image = Image.open(source).convert("RGB")
    width, height = image.size
    if ratio:
        crop_width = min(width, round(height * ratio))
        left = crop_left(width, crop_width, center)
        image = image.crop((left, 0, left + crop_width, height))
        width = crop_width
    if width > max_width:
        image = image.resize((max_width, round(height * max_width / width)), Image.LANCZOS)
    image = image.crop((0, 0, image.width & ~1, image.height & ~1))
    image.save(target, format="WEBP", quality=quality, method=5)
    return image.size


def centers(text, count):
    """'0.5' 或 '0:.45,60:.3' → 每一张的裁切中心。"""
    if ":" not in text:
        return [float(text)] * count
    keys = sorted((int(a), float(b)) for a, b in (part.split(":") for part in text.split(",")))
    result = []
    for i in range(count):
        before = max((k for k in keys if k[0] <= i), default=keys[0])
        after = min((k for k in keys if k[0] >= i), default=keys[-1])
        t = 0 if before[0] == after[0] else (i - before[0]) / (after[0] - before[0])
        result.append(before[1] + (after[1] - before[1]) * t * t * (3 - 2 * t))
    return result


def download_order(count):
    """先每隔 12 张取一张，再 6、2，最后补齐。返回顺序，以及不含最后一步的张数。"""
    order, seen, half = [], set(), 0
    for step in (12, 6, 2, 1):
        if step == 1:
            half = len(order)
        for i in [*range(0, count, step), count - 1]:
            if i not in seen:
                seen.add(i)
                order.append(i)
    return order, half


# ---- 动图 WebP：把几张单独的 WebP 拼成一个文件 ----


def u24(number):
    return struct.pack("<I", number)[:3]


def chunk(tag, data):
    return tag + struct.pack("<I", len(data)) + data + (b"\0" if len(data) & 1 else b"")


def read_picture(path):
    data = open(path, "rb").read()
    at = 12
    while at < len(data):
        tag, size = data[at : at + 4], struct.unpack("<I", data[at + 4 : at + 8])[0]
        end = at + 8 + size + (size & 1)
        if tag == b"VP8 ":
            width, height = struct.unpack("<HH", data[at + 14 : at + 18])
            return data[at:end], width & 0x3FFF, height & 0x3FFF
        at = end
    raise ValueError(f"{path} 不是普通的 WebP")


def join_pictures(paths, target):
    pictures = [read_picture(p) for p in paths]
    width, height = max(p[1] for p in pictures), max(p[2] for p in pictures)
    data = b"WEBP" + chunk(b"VP8X", b"\x02\0\0\0" + u24(width - 1) + u24(height - 1))
    data += chunk(b"ANIM", b"\0" * 6)
    for body, w, h in pictures:
        data += chunk(b"ANMF", u24(0) * 2 + u24(w - 1) + u24(h - 1) + u24(42) + b"\x02" + body)
    with open(target, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", len(data)) + data)


def tiny_preview(path):
    """最先显示的模糊小图，直接写在 film-data.js 里。"""
    image = Image.open(path).convert("RGB")
    out = io.BytesIO()
    small = image.resize((48, max(1, 48 * image.height // image.width)), Image.BOX)
    small.save(out, format="WEBP", quality=45)
    return "data:image/webp;base64," + base64.b64encode(out.getvalue()).decode()


def read_arguments(argv):
    options = {"w": "1600", "q": "68", "every": "1", "crop": "0.8", "cx": "0.5", "double-click": ""}
    sources, target, i = {}, None, 0
    while i < len(argv):
        word = argv[i]
        if word == "--double-click":
            options["double-click"] = "yes"
        elif word.startswith("--"):
            if word[2:] not in options or i + 1 >= len(argv):
                sys.exit(f"不认识的选项 {word}\n\n{__doc__}")
            options[word[2:]] = argv[i + 1]
            i += 1
        elif "=" in word:
            name, value = word.split("=", 1)
            sources[name] = value
        else:
            target = word
        i += 1
    if not target or "wide" not in sources:
        sys.exit(__doc__)
    return target, sources, options


def main():
    target, sources, options = read_arguments(sys.argv[1:])
    quality, every, ratio = int(options["q"]), int(options["every"]), float(options["crop"])
    found = {name: list_frames(source, every) for name, source in sources.items()}
    count = len(found["wide"])
    if count < 2:
        sys.exit("wide 里没有找到连续的画面")

    order, half = download_order(count)
    packs = [order[i : min(i + PER_PACK, half)] for i in range(0, half, PER_PACK)]
    half_packs = len(packs)
    packs += [order[i : i + PER_PACK] for i in range(half, count, PER_PACK)]
    center = centers(options["cx"], count)

    jobs = {"wide": (found["wide"], int(options["w"]), 0)}
    jobs["tall"] = (found["tall"], 1080, 0) if "tall" in found else (found["wide"], 1080, ratio)

    sets = {}
    for name, (files, max_width, crop) in jobs.items():
        if len(files) != count:
            sys.exit(f"{name} 有 {len(files)} 张，和 wide 的 {count} 张不一样")
        work = tempfile.mkdtemp(prefix="film-")
        tasks = [(f, f"{work}/{i:04d}.webp", max_width, quality, crop, center[i]) for i, f in enumerate(files)]
        with Pool() as pool:
            width, height = pool.map(convert, tasks)[0]

        folder = f"{target}/film/{name}"
        shutil.rmtree(folder, ignore_errors=True)
        os.makedirs(folder)
        for k, pack in enumerate(packs):
            join_pictures([f"{work}/{i:04d}.webp" for i in pack], f"{folder}/{k:02d}.webp")

        sets[name] = {"dir": f"film/{name}", "w": width, "h": height, "lq": tiny_preview(f"{work}/0000.webp")}
        if crop:  # 标注的位置按电脑版写，网页用这个换算到手机版
            full_width, full_height = Image.open(files[0]).size
            crop_width = min(full_width, round(full_height * crop))
            lefts = [crop_left(full_width, crop_width, c) / full_width for c in center]
            sets[name]["cut"] = [round(crop_width / full_width, 4), *(round(x, 4) for x in lefts)]
        shutil.rmtree(work)

        total = sum(os.path.getsize(p) for p in glob.glob(f"{folder}/*.webp")) / 1e6
        first = os.path.getsize(f"{folder}/00.webp") / 1e3
        note = "　← 太大：先 --every 2，再减 --q，最后减 --w" if total > LIMIT_MB[name] else ""
        print(f"{name}：{count} 张 {width}×{height}，{len(packs)} 个文件共 {total:.1f} MB，第一个 {first:.0f} KB{note}")

        if options["double-click"]:
            for path in glob.glob(f"{folder}/*.webp"):
                key = f"film/{name}/{os.path.basename(path)}"
                text = base64.b64encode(open(path, "rb").read()).decode()
                with open(path[:-4] + "js", "w") as f:
                    f.write(f"(self.FILM_FILES??={{}})[{json.dumps(key)}]={json.dumps(text)};\n")

    data = {"count": count, "half": half_packs, "packs": packs, "sets": sets}
    with open(f"{target}/film-data.js", "w") as f:
        f.write("self.FILM_DATA=" + json.dumps(data, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    main()
