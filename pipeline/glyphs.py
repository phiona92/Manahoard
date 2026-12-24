"""Draws scanner/glyphs.ts, small pictures of the characters in the collector line.
Only needed to change them: python3 pipeline/glyphs.py Montserrat-SemiBold.ttf (needs Pillow; the font is OFL-1.1)."""
import base64, math, sys
from PIL import Image,ImageDraw,ImageFont
CAP=24;SS=8;H=30  # rows: 3 above cap line, 3 below baseline
f=ImageFont.truetype(sys.argv[1],round(CAP*SS/0.7))
out=[]
def add(c,im,adv):
    im=im.resize((im.width//SS,H),Image.BOX); d=[round(v/17) for v in im.getdata()]
    if len(d)%2: d.append(0)
    out.append(f"  {c!r}: [{adv/SS/CAP:.3f}, {im.width}, '{base64.b64encode(bytes(d[i]<<4|d[i+1] for i in range(0,len(d),2))).decode()}'],")
for c in '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ/':
    adv=f.getlength(c); w=(int(adv/SS)+3)*SS; im=Image.new('L',(w,H*SS),0); ImageDraw.Draw(im).text((SS,(H-3)*SS),c,fill=255,font=f,anchor='ls'); add(c,im,adv)
def shape(c,pts=None,r=None):
    w=26*SS if c=='★' else 14*SS; im=Image.new('L',(w,H*SS),0); d=ImageDraw.Draw(im); cy=(3+CAP/2)*SS
    if r: d.ellipse([w/2-r,cy-r,w/2+r,cy+r],fill=255)
    else:
        R=12.5*SS; q=[(w/2+(R if i%2==0 else R*.4)*math.sin(i*math.pi/5),cy-(R if i%2==0 else R*.4)*math.cos(i*math.pi/5)) for i in range(10)]; d.polygon(q,fill=255)
    add(c,im,w)
shape('•',r=4.6*SS); shape('★')
open('scanner/glyphs.ts','w').write('''/**
 * The characters of the collector line, drawn from Montserrat SemiBold (OFL-1.1, see THIRD_PARTY.md), which is
 * close to what is printed on cards. Capitals are 24 rows high, with 3 rows of space above and below.
 * Each entry: advance in capital heights, width in pixels, 4-bit grey values as base64.
 */
export const GLYPH_CAP = 24, GLYPH_H = 30, GLYPH_PAD = 3;
export const GLYPHS: Record<string, [advance: number, w: number, data: string]> = {
'''+'\n'.join(out)+'\n};\n')
