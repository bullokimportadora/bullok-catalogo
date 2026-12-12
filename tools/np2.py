import numpy as np
from PIL import Image
def bands_of(mask,H,W,frac=0.08):
    sub=mask[H//2:, W//4:]; on=sub.sum(1)>W*frac; b=[];y=0
    while y<len(on):
        if on[y]:
            y0=y
            while y<len(on) and on[y]: y+=1
            if y-y0>=6: b.append((y0+H//2,y+H//2))
        else: y+=1
    return b
def strip_any(cell):
    a=np.asarray(cell.convert('RGB')).astype(int); H,W=a.shape[:2]; R,G,B=a[...,0],a[...,1],a[...,2]
    darkbg=a.mean()<110
    if darkbg: green=(G>90)&(G-R>15)&(G-B>60)
    else: green=(G>170)&(R>90)&(R<190)&(B<110)&(G-R>40)
    if darkbg:
        low=green[H//2:]
        cc=low.sum(0); labc=np.where(cc>cc.max()*0.6)[0]
        if len(labc)<20: return None,'pocas filas'
        # contiguous run containing argmax
        m=int(np.argmax(cc)); l=m; r=m
        while l>0 and cc[l-1]>cc.max()*0.4: l-=1
        while r<W-1 and cc[r+1]>cc.max()*0.4: r+=1
        fr=green[:, l+6:r-6].mean(1)
        on=fr>0.75; b=[]; y=H//2
        while y<H:
            if on[y]:
                y0=y
                while y<H and on[y]: y+=1
                if y-y0>=8: b.append((y0,y))
            else: y+=1
    else:
        b=bands_of(green,H,W,0.08)
    if len(b)<3: return None,'pocas filas'
    y0,y1=b[-1]
    if not (12<=y1-y0<=40) or y0<H*0.6: return None,'fila rara'
    xs=np.where(green[y0:y1].sum(0)>(y1-y0)*0.5)[0]; gx0,gx1=xs.min(),xs.max()
    band=a[y0+3:y1-3]
    if darkbg:
        edge=(band.mean(-1)>110)
    else:
        edge=(band.sum(-1)<200)
        if edge[:,gx1+20:].sum(0).max()<(y1-y0-6)*0.6: edge=(np.abs(band-255).sum(-1)>90)
    cols=np.where(edge.sum(0)>(y1-y0-6)*0.6)[0]; cols=cols[cols>gx1+20]
    if not len(cols): return None,'sin borde derecho'
    xr=cols.max()
    out=a.copy()
    if darkbg:
        ref=a[min(H-1,y1+8):min(H,y1+16), gx0:xr]
        col=np.median(ref.reshape(-1,3),0)
        out[y0-1:y1+5, gx0-4:xr+5]=col
    else:
        dk=(a.sum(-1)<200)
        yt=y0
        for yy in range(y0-1,max(0,y0-12),-1):
            if dk[yy,gx0:xr].mean()>0.5: yt=yy+1;break
        yb=y1
        for yy in range(y1,min(H,y1+15)):
            if dk[yy,gx0:xr].mean()>0.5: yb=yy
        out[yt:yb+3, max(0,gx0-12):xr+4]=255
    return Image.fromarray(out.astype('uint8')),None
