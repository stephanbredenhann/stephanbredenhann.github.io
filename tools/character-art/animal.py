"""An animal, or anything else that is cut out: photo + mask + depth -> grid. Made the elephant on the homepage.

    pip install pillow numpy
    python animal.py photo.jpg mask.png depth.png elephant.bin check.png 98 .42

98 is the number of rows, .42 the depth compared with the height. The mask and the depth come from cutout-and-depth.html.
The admin does the same in the browser, see src/Site.Web/src/art/grid.ts. Tuned for the elephant: the feet are cut where the
grass starts, the trunk hangs in shadow and is lifted, and the tusks are found by their colour.
"""
import numpy as np,sys
from PIL import Image,ImageFilter
photo,mask,depth,out,pic,rows=sys.argv[1:7]; r=int(rows)
P=Image.open(photo).convert('RGB'); M=Image.open(mask).convert('RGBA').split()[3].resize(P.size); D=Image.open(depth).convert('L').resize(P.size)
m=np.asarray(M)/255.; 
# feet end where the grass starts
m[int(P.size[1]*.917):]=0; M=Image.fromarray((m*255).astype(np.uint8))
x0,y0,x1,y1=M.point(lambda v:255*(v>128)).getbbox(); ch=(y1-y0)/r; cw=ch*2/3; c=int(np.ceil((x1-x0)/cw)); box=(x0,y0,x0+c*cw,y0+r*ch)
rgb=np.asarray(P).astype(float); L=rgb@[.5,.4,.1]          # red dust reads bright, the way it looks
L=Image.fromarray(np.clip(L,0,255).astype(np.uint8))
res=lambda i:np.asarray(i.resize((c,r),Image.BOX,box=box)).astype(float)
a=res(M)/255; on=a>.5
Mf=m**2; W=np.asarray(L).astype(float)*Mf
I=lambda v:Image.fromarray(v.astype(np.float32))
# averages over the animal only, so no sky leaks in at the edges
def gauss(v,s):
    k=np.exp(-.5*(np.arange(-3*s,3*s+1)/s)**2); k/=k.sum()
    for ax in (0,1): v=np.apply_along_axis(lambda x:np.convolve(np.pad(x,3*s),k,'valid'),ax,v)
    return v
flt=lambda v,s:np.asarray(I(gauss(v,s) if s else v).resize((c,r),Image.BOX,box=box))
near=lambda s:flt(W,s)/np.maximum(flt(Mf,s),.02)
l=near(0); soft=near(16)
d0=res(D); d0=np.clip((d0-np.percentile(d0[on],2))/(np.percentile(d0[on],99.5)-np.percentile(d0[on],2)),0,1) 
q=lambda v,p:np.percentile(v[on],p)
base=np.clip((soft-q(soft,3))/(q(soft,97)-q(soft,3)),0,1)
yr=np.mgrid[0:r,0:c][0]/r; base=np.maximum(base,np.where((d0>.72)&(yr>.45),.42,0))   # the trunk hangs in shadow; let it show
detail=(l-soft)/np.maximum(soft,30)                       # wrinkles
t=(.2+.52*base**.62)*(.62+.5*d0**.8)+.95*np.clip(detail,-.35,.45)*(.45+.55*base**.5)
hsv=np.asarray(P.convert('HSV')).astype(float); tusk=res(Image.fromarray(((hsv[...,1]<120)&(hsv[...,2]>165)).astype(np.uint8)*255))/255
yy,xx=np.mgrid[0:r,0:c]; tusk*=((yy>r*.4)&(yy<r*.64)&(xx>c*.4)&(xx<c*.7)); t=np.maximum(t,tusk*1.0)
t=np.clip(t,.05,1)
DD=np.asarray(D).astype(float); hard=(m>.6)*1.
d=flt(DD*hard,0)/np.maximum(flt(hard,0),.02); lo,hi=q(d,2),q(d,99.5); d=np.clip((d-lo)/(hi-lo),0,1)*255
# the photo's soft edges give half depths; each cell takes the side it is nearest to
from numpy.lib.stride_tricks import sliding_window_view as win
g=np.where(on,d,np.nan); w=win(np.pad(g,1,constant_values=np.nan),(3,3)).reshape(r,c,9)
import warnings; warnings.simplefilter('ignore'); top,bot=np.nanmax(w,2),np.nanmin(w,2); edge=(top-bot)>45
d=np.where(on&edge,np.where(top-d<(d-bot)*1.6,top,bot),d)
T=np.where(on,np.clip(np.round(t*254)+1,1,255),0).astype(np.uint8)
print(c,r,on.sum())
open(out,'wb').write(np.array([c,r,round(cw*100),round(ch*100),round(ch*r*float(sys.argv[7]))],'<u2').tobytes()+T.tobytes()+np.where(on,d,0).round().astype(np.uint8).tobytes())
o=[Image.fromarray(x.astype(np.uint8)).resize((c*5,round(r*7.5)),0) for x in (T,np.where(on,d,0))]; z=Image.new('L',(c*10,o[0].size[1])); z.paste(o[0],(0,0)); z.paste(o[1],(c*5,0)); z.save(pic)
