# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright 2026 keiimai
"""ホーム画面に追加したときのアイコン（icons/icon-*.png）を作る。

青の地に、白い時計を描く（BLS計測器のアイコンと同じ青）。外の部品は使わない（Python の標準だけで PNG を書く）。

使い方（このフォルダのいちばん上で実行する）:

    python3 src/make_icons.py
"""

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# 180 は iPhone、192 と 512 は Android などで使う大きさ
SIZES = [180, 192, 512]

BLUE = (0x0C, 0x5A, 0xA6)  # BLS計測器のアイコン・見出しの色と同じ青
WHITE = (0xFF, 0xFF, 0xFF)

# 長さはアイコンの幅を 1 としたもの。端末が丸く切り抜いても欠けないよう、真ん中に小さめに置く
RING_RADIUS = 0.27
RING_WIDTH = 0.05
HAND_WIDTH = 0.05
MINUTE_HAND = (0.0, -0.19)  # 12 時の向き
HOUR_HAND = (0.13, 0.0)     # 3 時の向き

SAMPLES = 4


def near_segment(x, y, bx, by, half):
    """(0,0) から (bx,by) までの太さ 2*half の線（端は丸い）の上か。"""
    t = max(0.0, min(1.0, (x * bx + y * by) / (bx * bx + by * by)))
    dx = x - bx * t
    dy = y - by * t
    return dx * dx + dy * dy <= half * half


def is_white(x, y):
    r = math.hypot(x, y)
    if abs(r - RING_RADIUS) <= RING_WIDTH / 2:
        return True
    if near_segment(x, y, *MINUTE_HAND, HAND_WIDTH / 2):
        return True
    return near_segment(x, y, *HOUR_HAND, HAND_WIDTH / 2)


def icon(size):
    rows = []
    for py in range(size):
        row = bytearray([0])  # 行ごとのフィルターの種類（なし）
        for px in range(size):
            hits = 0
            for sy in range(SAMPLES):
                for sx in range(SAMPLES):
                    x = (px + (sx + 0.5) / SAMPLES) / size - 0.5
                    y = (py + (sy + 0.5) / SAMPLES) / size - 0.5
                    if is_white(x, y):
                        hits += 1
            share = hits / (SAMPLES * SAMPLES)
            row.extend(round(n + (w - n) * share) for n, w in zip(BLUE, WHITE))
        rows.append(bytes(row))
    return b"".join(rows)


def png(size, raw):
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # 8 ビットの RGB
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def main():
    folder = ROOT / "icons"
    folder.mkdir(exist_ok=True)
    for size in SIZES:
        path = folder / f"icon-{size}.png"
        path.write_bytes(png(size, icon(size)))
        print(path.relative_to(ROOT))


if __name__ == "__main__":
    main()
