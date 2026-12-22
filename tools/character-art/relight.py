"""Finishing the portrait: gives the face the light of the photo, and the neck one quiet tone.

    python relight.py before.bin photo.jpg after.bin check.png x 1.3 74

Shading that only looks at its surroundings made a dark band under the chin, which reads as a double chin. So the face takes
the soft light of the photo (1.3 is how strongly), and the neck is even (74 is how bright), a little darker to the sides and
further back than the jaw. The shape of the face is not touched. `jaw` and `collar` were traced by hand on this one photo,
and X0, Y0 say where the grid starts on it. The fifth argument is not used.
"""
import numpy as np,sys
from PIL import Image,ImageDraw,ImageFilter
src,photo,out,pic,mode=sys.argv[1:6]
b=bytearray(open(src,'rb').read()); c,r=(int(v) for v in np.frombuffer(bytes(b[:4]),'<u2')); n=c*r
t=np.frombuffer(bytes(b[10:10+n]),np.uint8).reshape(r,c).astype(float); d=np.frombuffer(bytes(b[10+n:10+2*n]),np.uint8).reshape(r,c).astype(float)
X0,Y0=1.8,193
P=lambda q:[(250+(x-6)/1.607,800+(y-13)/1.607) for x,y in q]
jaw=P([(150,205),(168,250),(190,287),(215,322),(258,347),(310,360),(370,369),(430,375),(480,379),(540,374),(590,359),(640,340),(680,308),(710,272),(740,225),(752,165)])
collar=P([(800,480),(735,590),(680,635),(620,690),(560,745),(510,770),(455,750),(400,720),(330,660),(250,580),(195,485),(120,470)])
k=8
def cover(poly):
    m=Image.new('L',(c*k,r*k)); ImageDraw.Draw(m).polygon([((x-X0)/6.4*k,(y-Y0)/9.6*k) for x,y in poly],fill=255); return np.asarray(m.resize((c,r),Image.BOX)).astype(float)/255
neck=cover(jaw+collar)*(t>0)
im=Image.open(photo).convert('L'); box=(X0,Y0,X0+c*6.4,Y0+r*9.6)
L=np.asarray(im.resize((c,r),Image.BOX,box=box)).astype(float)
soft=np.asarray(im.filter(ImageFilter.GaussianBlur(9)).resize((c,r),Image.BOX,box=box)).astype(float)
yy,xx=np.mgrid[0:r,0:c]+.5
# the face: above the jaw line, below the hair; the photo's soft light decides how bright it is
line=np.interp(xx[0],[(x-X0)/6.4 for x,_ in jaw],[(y-Y0)/9.6 for _,y in jaw],left=0,right=0)
face=(yy<line[None,:]+.6)*(t>0)*(1-neck)
top=np.percentile(soft[(face>0)&(yy>30)],88)
gain=np.clip(soft/top,0,1.12)**float(sys.argv[6])
mask=np.asarray(Image.fromarray((face*255*np.clip((yy-34)/12,0,1)).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(float)/255
new=t*(1-mask)+t*gain*mask
# neck: even, a little darker to the sides so it is round, and sinking away towards the collar
cx=np.interp(yy[:,0],[60,85,110],[76,80,84])[:,None]; round_=np.clip(1-((xx-cx)/27)**2,0,1)**.5
ref=float(sys.argv[7])
tex=np.clip(L/np.maximum(soft,1),.94,1.06)
down=np.clip((yy-np.interp(xx[0],[(x-X0)/6.4 for x,_ in jaw],[(y-Y0)/9.6 for _,y in jaw])[None,:])/26,0,1)
q=ref*(.25+.75*round_)*(1.12-.5*down)*tex
new=new*(1-neck)+q*neck
deep=d-neck*24
new=np.where(t>0,np.clip(new,1,255),0)
b[10:10+n]=new.round().astype(np.uint8).tobytes(); b[10+n:10+2*n]=np.clip(deep,0,255).round().astype(np.uint8).tobytes(); open(out,'wb').write(b)
o=[im.crop(tuple(map(int,box))).resize((c*5,round(r*7.5)))]+[Image.fromarray(a.clip(0,255).astype(np.uint8)).resize((c*5,round(r*7.5)),0) for a in (t,new)]
w,h=o[0].size; z=Image.new('L',(w*3,h)); [z.paste(i,(j*w,0)) for j,i in enumerate(o)]; z.save(pic)
