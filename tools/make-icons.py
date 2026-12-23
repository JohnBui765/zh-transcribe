"""Draws the app icon: a blue-and-white porcelain plate with the character 听 (tīng, to listen).

    pip install cairocffi fonttools
    python tools/make-icons.py path/to/LXGWWenKai-Medium.ttf

The font is LXGW WenKai (SIL Open Font License), https://github.com/lxgw/LxgwWenKai
"""
import math
import sys
from pathlib import Path

import cairocffi as cairo
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

OUT = Path(__file__).resolve().parent.parent / "docs" / "icons"
WHITE, GLAZE, COBALT = (1, 1, 1), (0xF4 / 255, 0xF6 / 255, 0xFB / 255), (0x1D / 255, 0x4F / 255, 0xA6 / 255)

font = TTFont(sys.argv[1])
glyphs = font.getGlyphSet()
glyph = glyphs[font.getBestCmap()[ord("听")]]
bounds = BoundsPen(glyphs)
glyph.draw(bounds)
left, bottom, right, top = bounds.bounds
recording = DecomposingRecordingPen(glyphs)
glyph.draw(recording)


def draw_glyph(ctx, size, centre):
    """Fills 听 in a square of the given size around the centre."""
    scale = size / max(right - left, top - bottom)
    ctx.save()
    ctx.translate(centre, centre)
    ctx.scale(scale, -scale)  # fonts measure upwards, pictures downwards
    ctx.translate(-(left + right) / 2, -(bottom + top) / 2)
    for step, points in recording.value:
        if step == "moveTo":
            ctx.move_to(*points[0])
        elif step == "lineTo":
            ctx.line_to(*points[0])
        elif step == "curveTo":
            ctx.curve_to(*points[0], *points[1], *points[2])
        elif step == "qCurveTo":  # TrueType curves: turn each piece into a cubic curve
            start = ctx.get_current_point()
            offs, end = points[:-1], points[-1]
            for i, control in enumerate(offs):
                stop = end if i == len(offs) - 1 else ((control[0] + offs[i + 1][0]) / 2, (control[1] + offs[i + 1][1]) / 2)
                c1 = [start[k] + 2 / 3 * (control[k] - start[k]) for k in (0, 1)]
                c2 = [stop[k] + 2 / 3 * (control[k] - stop[k]) for k in (0, 1)]
                ctx.curve_to(*c1, *c2, *stop)
                start = stop
        elif step == "closePath":
            ctx.close_path()
    ctx.restore()
    ctx.fill()


def draw(size, plate, background, name):
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    ctx = cairo.Context(surface)
    centre, radius = size / 2, size * plate / 2
    if background:
        ctx.set_source_rgb(*background)
        ctx.paint()
    ctx.set_source_rgb(*COBALT)  # the rim
    ctx.arc(centre, centre, radius, 0, 2 * math.pi)
    ctx.fill()
    ctx.set_source_rgb(*WHITE)
    ctx.arc(centre, centre, radius * 0.90, 0, 2 * math.pi)
    ctx.fill()
    ctx.set_source_rgb(*COBALT)  # the thin inner ring that such plates have
    ctx.set_line_width(radius * 0.028)
    ctx.arc(centre, centre, radius * 0.82, 0, 2 * math.pi)
    ctx.stroke()
    draw_glyph(ctx, radius * 1.12, centre)
    OUT.mkdir(exist_ok=True)
    surface.write_to_png(str(OUT / name))


draw(192, 1.0, None, "icon-192.png")
draw(512, 1.0, None, "icon-512.png")
draw(512, 0.78, GLAZE, "icon-maskable-512.png")  # Android and some launchers crop the edges
