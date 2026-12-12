import numpy as np, json, sys
from PIL import Image
def find_rows(cell):
    a=np.asarray(cell).astype(int); R,G,B=a[...,0],a[...,1],a[...,2]
    green=(G>170)&(R>90)&(R<190)&(B<110)&(G-R>40)
    H,W=green.shape
    # only lower half, right 75%
    sub=green[H//2:, W//4:]
    rows=sub.sum(1)
    on=rows>W*0.08
    bands=[];y=0
    while y<len(on):
        if on[y]:
            y0=y
            while y<len(on) and on[y]: y+=1
            if y-y0>=6: bands.append((y0+H//2,y+H//2))
        else: y+=1
    return green,bands
def strip(cell):
    a=np.asarray(cell).copy()
    green,bands=find_rows(cell)
    if len(bands)<3: return None,'pocas bandas %d'%len(bands)
    y0,y1=bands[-1]
    gy=green[y0:y1]
    xs=np.where(gy.sum(0)>(y1-y0)*0.5)[0]
    gx0,gx1=xs.min(),xs.max()
    dark=(a[...,:3].sum(-1)<200)
    band=dark[y0+2:y1-2]
    cols=np.where(band.sum(0)>(y1-y0-4)*0.6)[0]
    right=cols[cols>gx1+20]
    xr=right.max() if len(right) else None
    if xr is None: return None,'sin borde derecho'
    # bottom border: first row below y1 mostly dark across gx0..xr
    yb=y1
    for yy in range(y1, min(a.shape[0], y1+15)):
        if dark[yy,gx0:xr].mean()>0.5: yb=yy
    # top of row: border line just above y0 (keep it as new bottom)
    yt=y0
    for yy in range(y0-1, max(0,y0-12),-1):
        if dark[yy,gx0:xr].mean()>0.5: yt=yy+1; break
    # keep the border line above: find its thickness, then erase from below it
    a[yt:yb+3, max(0,gx0-12):xr+4]=255
    return Image.fromarray(a),None
if __name__=='__main__':
    d=json.load(open('/home/claude/bullok-catalogo/productos.json'));G=d['sprite']['grid']
    refs=sys.argv[1:]
    out=Image.new('RGB',(300*len(refs),600),'white')
    for i,r in enumerate(refs):
        p=next(x for x in d['productos'] if x['ref']==r)
        im=Image.open('/home/claude/bullok-catalogo/'+p['sh']).convert('RGB');cw=im.size[0]//G
        c,ro=p['ci']%G,p['ci']//G; cell=im.crop((c*cw,ro*cw,(c+1)*cw,(ro+1)*cw))
        n,err=strip(cell); print(r,err, find_rows(cell)[1])
        out.paste(cell.resize((300,300)),(i*300,0))
        if n: out.paste(n.resize((300,300)),(i*300,300))
    out.save('/tmp/np_test.jpg')
