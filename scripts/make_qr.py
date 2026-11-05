from PIL import Image, ImageDraw, ImageFont, ImageFilter
import qrcode, math, os

URL = "https://tmword.xyz/eatmap/"
OUT = "deliverables/eatmap-qr.png"
W, H = 1200, 1480
img = Image.new("RGB", (W, H), "#04090f")
d = ImageDraw.Draw(img)

# background radial-ish bands
for i in range(H):
    t = i / H
    r = int(4 + 8 * t)
    g = int(9 + 24 * t)
    b = int(15 + 27 * t)
    d.line([(0, i), (W, i)], fill=(r, g, b))

# glow
glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
for radius, alpha in [(700, 10), (560, 16), (430, 22), (300, 26)]:
    gd.ellipse([W/2-radius, 560-radius, W/2+radius, 560+radius], fill=(45, 212, 191, alpha))
glow = glow.filter(ImageFilter.GaussianBlur(56))
img = Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB")
d = ImageDraw.Draw(img)

# grid lines
for x in range(0, W, 80):
    d.line([(x, 0), (x, H)], fill=(94, 234, 212, 8) if False else (9, 28, 34))
for y in range(0, H, 80):
    d.line([(0, y), (W, y)], fill=(9, 28, 34))

# fonts
def font(path, size):
    return ImageFont.truetype(path, size)
msyh = "C:/Windows/Fonts/msyh.ttc"
msyhbd = "C:/Windows/Fonts/msyhbd.ttc"
consola = "C:/Windows/Fonts/consola.ttf"
consolab = "C:/Windows/Fonts/consolab.ttf"

# top brand pin
cx, cy = 105, 112
d.ellipse([cx-27, cy-27, cx+27, cy+27], outline=(94, 234, 212, 120), width=2)
d.ellipse([cx-12, cy-27, cx+12, cy+27], outline=(94, 234, 212, 60), width=1)
d.line([cx-27, cy, cx+27, cy], fill=(94, 234, 212, 45), width=1)
# pin
d.ellipse([cx-11, cy-27, cx+11, cy-5], fill=(94, 234, 212))
d.polygon([(cx-9, cy-10), (cx+9, cy-10), (cx, cy+16)], fill=(94, 234, 212))
d.ellipse([cx-4, cy-20, cx+4, cy-12], fill=(6, 19, 27))
d.text((150, 84), "逛吃地图", font=font(msyhbd, 40), fill=(238, 251, 247))
d.text((152, 136), "EAT & WANDER", font=font(consolab, 15), fill=(103, 129, 132))

# headline
d.text((80, 230), "把这颗星球", font=font(msyh, 64), fill=(240, 251, 247))
d.text((80, 312), "装进口袋。", font=font(msyh, 64), fill=(94, 234, 212))
d.text((82, 414), "扫码打开逛吃地图 · 登录后就能标记你的待玩与已玩", font=font(msyh, 22), fill=(137, 164, 166))

# QR card
qr = qrcode.QRCode(version=None, error_correction=qrcode.constants.ERROR_CORRECT_H, box_size=14, border=2)
qr.add_data(URL)
qr.make(fit=True)
qimg = qr.make_image(fill_color="#07131b", back_color="#f4fffc").convert("RGB")
qr_size = 760
qimg = qimg.resize((qr_size, qr_size), Image.NEAREST)
card_w = 840
card_x = (W - card_w) // 2
card_y = 500
# shadow
shadow = Image.new("RGBA", (W, H), (0,0,0,0))
sd = ImageDraw.Draw(shadow)
sd.rounded_rectangle([card_x-14, card_y-14, card_x+card_w+14, card_y+card_w+14], radius=38, fill=(0, 0, 0, 120))
shadow = shadow.filter(ImageFilter.GaussianBlur(22))
img = Image.alpha_composite(img.convert("RGBA"), shadow).convert("RGB")
d = ImageDraw.Draw(img)
d.rounded_rectangle([card_x, card_y, card_x+card_w, card_y+card_w], radius=30, fill=(244, 255, 252))
img.paste(qimg, (card_x + (card_w-qr_size)//2, card_y + (card_w-qr_size)//2))

# center pin badge
bx, by = W//2, card_y + card_w//2
d.ellipse([bx-38, by-38, bx+38, by+38], fill=(244, 255, 252))
d.ellipse([bx-34, by-34, bx+34, by+34], fill=(7, 19, 27))
d.ellipse([bx-12, by-29, bx+12, by-5], fill=(94, 234, 212))
d.polygon([(bx-10, by-12), (bx+10, by-12), (bx, by+18)], fill=(94, 234, 212))
d.ellipse([bx-4, by-21, bx+4, by-13], fill=(6, 19, 27))

# URL
d.text((W//2, 1392), URL, font=font(consola, 26), fill=(94, 234, 212), anchor="mm")
d.text((W//2, 1434), "建议在手机浏览器中「添加到主屏幕」", font=font(msyh, 18), fill=(103, 129, 132), anchor="mm")

img.save(OUT, quality=95)
print(OUT, img.size)
