from PIL import Image, ImageDraw
import math, os

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
os.makedirs(OUT, exist_ok=True)

def rounded_rect(draw, box, radius, fill):
    draw.rounded_rectangle(box, radius=radius, fill=fill)

def make_icon(size, maskable=False):
    scale = 4
    s = size * scale
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        bg = (5, 11, 18, 255)
        d.rectangle([0, 0, s, s], fill=bg)
    else:
        rounded_rect(d, [0, 0, s, s], int(s * 0.24), (5, 11, 18, 255))
    # subtle inner panel
    if not maskable:
        rounded_rect(d, [int(s*.035), int(s*.035), int(s*.965), int(s*.965)], int(s*.21), (8, 22, 28, 255))

    cx, cy = s / 2, s * 0.52
    r = s * (0.31 if maskable else 0.31)
    ring = max(1, int(s * 0.012))
    # graticule
    d.ellipse([cx-r, cy-r, cx+r, cy+r], outline=(94, 234, 212, 70), width=ring)
    d.ellipse([cx-r*0.44, cy-r, cx+r*0.44, cy+r], outline=(94, 234, 212, 38), width=max(1, ring-1))
    d.line([cx-r, cy, cx+r, cy], fill=(94, 234, 212, 30), width=max(1, ring-1))
    d.line([cx, cy-r, cx, cy+r], fill=(94, 234, 212, 22), width=max(1, ring-1))

    # pin shape
    pw = s * 0.205
    ph = s * 0.265
    top = cy - ph * 0.64
    pin = [
        (cx, top + ph),
        (cx - pw*0.38, top + ph*0.48),
        (cx - pw*0.5, top + ph*0.2),
        (cx - pw*0.5, top + ph*0.05),
        (cx - pw*0.38, top - ph*0.08),
        (cx - pw*0.18, top - ph*0.16),
        (cx, top - ph*0.17),
        (cx + pw*0.18, top - ph*0.16),
        (cx + pw*0.38, top - ph*0.08),
        (cx + pw*0.5, top + ph*0.05),
        (cx + pw*0.5, top + ph*0.2),
        (cx + pw*0.38, top + ph*0.48),
    ]
    # smooth pin with circle + triangle instead of polygon
    head_r = pw * 0.57
    head_cy = top + ph * 0.24
    d.ellipse([cx-head_r, head_cy-head_r, cx+head_r, head_cy+head_r], fill=(94, 234, 212, 255))
    d.polygon([(cx - head_r*0.78, head_cy + head_r*0.55), (cx + head_r*0.78, head_cy + head_r*0.55), (cx, top + ph)], fill=(94, 234, 212, 255))
    # highlight
    d.ellipse([cx-head_r*0.6, head_cy-head_r*0.6, cx+head_r*0.05, head_cy-head_r*0.05], fill=(190, 255, 244, 255))
    # hole
    hr = head_r * 0.36
    d.ellipse([cx-hr, head_cy-hr, cx+hr, head_cy+hr], fill=(7, 19, 29, 255))
    return img.resize((size, size), Image.LANCZOS)

make_icon(192).save(os.path.join(OUT, 'icon-192.png'))
make_icon(512).save(os.path.join(OUT, 'icon-512.png'))
make_icon(512, maskable=True).save(os.path.join(OUT, 'icon-maskable-512.png'))
make_icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
print('icons written')
