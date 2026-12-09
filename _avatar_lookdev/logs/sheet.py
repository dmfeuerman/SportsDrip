import sys
from PIL import Image, ImageDraw
a, b, out, shot = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
views = ["front","three_quarter","side","back"]
s = 0.4
rows = []
for d in (a, b):
    ims = [Image.open(f"{d}/{shot}_{v}.png").convert("RGB") for v in views]
    w, h = ims[0].size; W, H = int(w*s), int(h*s)
    row = Image.new("RGB", (W*4, H))
    for i, im in enumerate(ims): row.paste(im.resize((W, H)), (i*W, 0))
    ImageDraw.Draw(row).text((10, 10), d.split("/")[-1].upper(), fill=(255, 255, 255))
    rows.append(row)
sheet = Image.new("RGB", (rows[0].width, rows[0].height*2))
sheet.paste(rows[0], (0, 0)); sheet.paste(rows[1], (0, rows[0].height))
sheet.save(out)
