"""Generates mockup/brand-lockup.html: the SetOut wordmark as pure SVG
paths (Inter 800 outlines), with the dotted-S mark and/or the open-ring O
dropped into the word as real letters."""
import math
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

f = TTFont('/tmp/inter800.ttf'); gs = f.getGlyphSet(); cmap = f.getBestCmap(); hmtx = f['hmtx']
CAP_TOP, BASE = 1530, 0   # cap height incl. overshoot, font units (y-up)

def glyph_path(ch, x):
    """Outline of one letter at pen position x, flipped to y-down (top = cap)."""
    pen = SVGPathPen(gs)
    tp = TransformPen(pen, (1, 0, 0, -1, x, CAP_TOP))
    gs[cmap[ord(ch)]].draw(tp)
    return pen.getCommands()

def bez(p0, p1, p2, p3, t):
    u = 1 - t
    return tuple(u**3*a + 3*u*u*t*b + 3*u*t*t*c + t**3*d for a, b, c, d in zip(p0, p1, p2, p3))

def sample(segs, n=2000):
    pts = []
    for s in segs:
        for k in range(n):
            pts.append(bez(*s, k / n))
    pts.append(segs[-1][3])
    L = [0]
    for a, b in zip(pts, pts[1:]): L.append(L[-1] + math.dist(a, b))
    return pts, L

def at_len(pts, L, target):
    for i in range(1, len(L)):
        if L[i] >= target:
            return pts[i]
    return pts[-1]

def s_mark(x0, colors, w=1208, h=1530, white=False, sx=1.0, sy=1.0, dot_r=98, spacing=None):
    """Dotted S in a letter box: solid square start (bottom-left), a trail
    of dots, open ring at the end (top-right).
    sx/sy stretch the S's path (not the dots) wider and taller; sy grows it
    evenly above the cap height and below the baseline. dot_r gives every
    dot the same radius instead of growing. spacing keeps the gap between
    dots fixed, so a bigger S gets more dots rather than sparser ones.
    Locked (Luvean, 2026-12-13): same-size dots (dot_r=98) at the letter's
    own size. Growing dots started too small to survive a 16px tab icon,
    and a bigger S shrank the rest of the word in a fixed-height header."""
    X = lambda v: x0 + v
    # spine in y-down coordinates inside the box
    # Centerline of an S (y-down), traced from the bottom-left terminal to
    # the top-right one: the journey's direction. The arms are exaggerated
    # (Luvean, 2026-12-13): the lower arm starts further left and the upper
    # arm reaches further right than Inter's own S, so the mark is wider
    # (see S_EXTRA, which pushes the rest of the word along to make room).
    segs = [((-10, 1250), (160, 1372), (430, 1372), (620, 1366)),
            ((620, 1366), (880, 1358), (1045, 1265), (1045, 1078)),
            ((1045, 1078), (1045, 895), (825, 842), (606, 790)),
            ((606, 790), (388, 738), (168, 660), (168, 468)),
            ((168, 468), (168, 278), (390, 168), (640, 168)),
            ((640, 168), (900, 168), (1130, 215), (1255, 330))]
    mid = CAP_TOP / 2
    segs = [tuple((x * sx, (y - mid) * sy + mid) for x, y in seg) for seg in segs]
    pts, L = sample(segs, 400)
    total = L[-1]
    n = 11 if spacing is None else max(2, round((total - 630) / spacing) + 1)
    out = []
    # Square and ring enlarged (Luvean, 2026-12-13) so the start and end
    # of the journey read clearly at small sizes; the dots keep their gaps.
    sx, sy = pts[0]; side = 330
    out.append(f'<rect x="{X(sx - side/2):.0f}" y="{sy - side/2:.0f}" width="{side}" height="{side}" rx="72" fill="{colors[0]}" transform="rotate(-18 {X(sx):.0f} {sy:.0f})"/>')
    # Dots spread evenly from just after the square to just before the
    # ring (growing only if dot_r is None); the last one sits close to the ring.
    first, last = 335, total - 365
    for k in range(n):
        px, py = at_len(pts, L, first + (last - first) * k / (n - 1))
        r = dot_r if dot_r else 72 + 56 * (k / (n - 1))
        out.append(f'<circle cx="{X(px):.0f}" cy="{py:.0f}" r="{r:.0f}" fill="{colors[1]((k + 1) / n)}"/>')
    ex, ey = pts[-1]
    out.append(f'<circle cx="{X(ex):.0f}" cy="{ey:.0f}" r="172" fill="none" stroke="{colors[2]}" stroke-width="122"/>')
    return "\n".join(out)

def mix(c1, c2, t):
    a = [int(c1[i:i+2], 16) for i in (1, 3, 5)]; b = [int(c2[i:i+2], 16) for i in (1, 3, 5)]
    return "#%02x%02x%02x" % tuple(round(x + (y - x) * t) for x, y in zip(a, b))

S_EXTRA = 120   # the exaggerated S is wider than Inter's own S

COLOR = (("#20296A"), (lambda t: mix("#4E3A9A", "#E8687A", t)), "#FF8E6E")
WHITE = (("#FFFFFF"), (lambda t: f"rgba(255,255,255,{0.7 + 0.25*t:.2f})"), "#FFE1CC")

def wordmark(variant, white=False, **sopt):
    """variant: 'plain' | 'S' (mark as S) | 'O' (ring as O) | 'SO' (both).
    sopt passes the S options (sx, sy, dot_r, spacing) through to s_mark."""
    ink = "#FFFFFF" if white else "#1A1420"
    # Every letter is one solid colour (Luvean, 2026-12-13): a multicolour
    # "Out" on its own can read as an LGBTQ+ reference, which isn't what
    # the app is about. Colour lives only in the mark.
    out_fill = ink
    x = 0; parts = []
    word = "SetOut"
    outStart = outEnd = None
    for i, ch in enumerate(word):
        adv = hmtx[cmap[ord(ch)]][0]
        if i == 3: outStart = x
        if ch == "S" and variant in ("S", "SO"):
            parts.append(s_mark(x + 72 + 40, WHITE if white else COLOR, white=white, **sopt))
            adv += S_EXTRA + round((sopt.get("sx", 1) - 1) * 1265)
        elif ch == "O" and variant in ("O", "SO"):
            # The open ring from the mark, sized and weighted as Inter's O.
            cx, cy = x + 791, CAP_TOP - 745; r = 765 - 175
            stroke = "#FFE1CC" if white else "#F27A6B"   # one solid dawn coral
            parts.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{stroke}" stroke-width="350"/>')
        else:
            fill = out_fill if i >= 3 and variant != "plain_ink" else ink
            parts.append(f'<path d="{glyph_path(ch, x)}" fill="{fill}"/>')
        x += adv
    outEnd = x
    defs = f'''<defs><linearGradient id="outGrad" gradientUnits="userSpaceOnUse" x1="{outStart}" y1="0" x2="{outEnd}" y2="0">
      <stop offset="0" stop-color="#9A5BE0"/><stop offset=".55" stop-color="#EC5D8C"/><stop offset="1" stop-color="#FF8E6E"/></linearGradient>
      <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9A5BE0"/><stop offset=".6" stop-color="#EC5D8C"/><stop offset="1" stop-color="#FF8E6E"/></linearGradient></defs>'''
    pad = 60 + round((sopt.get("sy", 1) - 1) * CAP_TOP / 2)   # room above/below for a taller S
    # The frame starts left of 0 because the rotated start square's
    # corner reaches past the letter box.
    return f'<svg viewBox="-130 {-pad} {x + 170} {CAP_TOP + 2 * pad}" role="img" aria-label="SetOut">{defs}{"".join(parts)}</svg>'

def app_icon(**sopt):
    """Option 2's sky and waves (no sun) with the dotted S on top. A bigger
    S is scaled down to fill the same area, so only its shape changes."""
    W = 1024
    k = max(sopt.get("sx", 1), sopt.get("sy", 1)); sc = 0.40 / k
    cx_mark = (1255 * sopt.get("sx", 1) - 10) / 2; cy_mark = CAP_TOP / 2
    tx, ty = 481 - cx_mark * sc, 502 - cy_mark * sc
    waves = f'''<path d="M0 {W*.72} C{W*.14} {W*.66} {W*.24} {W*.70} {W*.34} {W*.63} C{W*.44} {W*.56} {W*.54} {W*.63} {W*.64} {W*.58} C{W*.72} {W*.54} {W*.80} {W*.55} {W} {W*.52} L{W} {W} L0 {W}Z" fill="rgba(255,255,255,.12)"/>
      <path d="M0 {W*.82} C{W*.16} {W*.76} {W*.28} {W*.80} {W*.40} {W*.74} C{W*.52} {W*.69} {W*.64} {W*.75} {W*.76} {W*.71} C{W*.86} {W*.68} {W*.94} {W*.69} {W} {W*.68} L{W} {W} L0 {W}Z" fill="rgba(255,255,255,.17)"/>
      <path d="M0 {W*.91} C{W*.18} {W*.87} {W*.32} {W*.89} {W*.46} {W*.85} C{W*.60} {W*.82} {W*.76} {W*.85} {W} {W*.82} L{W} {W} L0 {W}Z" fill="rgba(255,255,255,.24)"/>'''
    s = s_mark(0, WHITE, white=True, **sopt)
    return f'''<svg viewBox="0 0 {W} {W}"><defs><linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#10173A"/><stop offset=".22" stop-color="#222C70"/><stop offset=".4" stop-color="#4E3A9A"/>
      <stop offset=".55" stop-color="#A2448A"/><stop offset=".64" stop-color="#E8687A"/><stop offset=".76" stop-color="#FF9473"/><stop offset="1" stop-color="#FFB08A"/></linearGradient>
      <filter id="lift" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#0B0F2E" flood-opacity=".35"/></filter></defs>
      <rect width="{W}" height="{W}" fill="url(#sky)"/>{waves}
      <g filter="url(#lift)" transform="translate({tx:.0f} {ty:.0f}) scale({sc:.3f})">{s}</g></svg>'''

V = [("A", "S", "The dotted S is the S", "The mark becomes the first letter. Reads as \"SetOut\" at a glance, and the journey (solid start, a trail of dots, open ring) is the word itself."),
     ("B", "O", "The open ring is the O", "Keeps the letters intact and turns the O into the mark's open ring: the part of the trip not planned yet. Quieter; the mark lives inside \"Out\"."),
     ("C", "SO", "Both", "Dotted S and ring O together. The most graphic, and the most to take in at small sizes.")]

html = open('tools/brand_tpl.html').read()
blocks = []
for key, var, title, desc in V:
    blocks.append(f'''<section class="var"><div class="var-h"><h3>{key} · {title}</h3></div><p class="idea">{desc}</p>
      <div class="var-grid"><div class="tile big">{wordmark(var)}</div>
      <div class="tile darkt"><svg class="waves" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M0 72 C14 66 24 70 34 63 C44 56 54 63 64 58 C72 54 80 55 100 52 L100 100 L0 100Z" fill="rgba(255,255,255,.14)"/><path d="M0 82 C16 76 28 80 40 74 C52 69 64 75 76 71 C86 68 94 69 100 68 L100 100 L0 100Z" fill="rgba(255,255,255,.2)"/><path d="M0 91 C18 87 32 89 46 85 C60 82 76 85 100 82 L100 100 L0 100Z" fill="rgba(255,255,255,.28)"/></svg><div class="wm-dark">{wordmark(var, white=True)}</div></div>
      <div class="tile sizes"><div class="lab">Header sizes</div><div class="s48">{wordmark(var)}</div><div class="s28">{wordmark(var)}</div><div class="s18">{wordmark(var)}</div></div></div></section>''')
html = html.replace("{{VARIANTS}}", "\n".join(blocks)).replace("{{PLAIN}}", wordmark("plain")).replace("{{ICON}}", app_icon())
open('mockup/brand-lockup.html', 'w').write(html)

# --- S options (2026-12-13): same-size dots, and a bigger S -------------
OPTS = [("1", "Today", "Dots grow along the path.", {"dot_r": None}),
        ("2", "Same-size dots  ★ locked", "Every dot one size; the ring alone says where it ends.", {"dot_r": 98}),
        ("3", "Same-size, bigger S", "15% wider and taller: rises above the other letters and dips below the line. Dots stay the same distance apart, so it gets more of them.", {"dot_r": 98, "sx": 1.15, "sy": 1.15, "spacing": 302}),
        ("4", "Same-size, much bigger S", "30% wider and taller. Clearly a mark beside the word now, not a letter in it.", {"dot_r": 98, "sx": 1.3, "sy": 1.3, "spacing": 302})]
rows = []
for key, title, desc, o in OPTS:
    rows.append(f'''<section class="opt"><div class="opt-h"><h3>{key} · {title}</h3><p>{desc}</p></div>
      <div class="tile big">{wordmark("S", **o)}</div>
      <div class="tile sizes"><div class="s28">{wordmark("S", **o)}</div><div class="s18">{wordmark("S", **o)}</div></div>
      <div class="tile icons"><div class="ib">{app_icon(**o)}</div><div class="fav" style="width:32px;height:32px;border-radius:8px">{app_icon(**o)}</div><div class="fav" style="width:16px;height:16px;border-radius:4px">{app_icon(**o)}</div></div></section>''')
page = open('tools/brand_s_tpl.html').read().replace("{{ROWS}}", "\n".join(rows))
open('mockup/brand-s-options.html', 'w').write(page)
print("ok")
