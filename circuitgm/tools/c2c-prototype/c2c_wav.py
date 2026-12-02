import numpy as np, wave, glob, os
sr=48000
for f in glob.glob('/home/claude/render/c2c/*.f32'):
    x=np.fromfile(f,dtype=np.float32).astype(np.float64)
    thr=10**(-66/20); idx=np.where(np.abs(x)>thr)[0]; end=min(len(x),idx[-1]+int(0.02*sr)) if len(idx) else len(x)
    y=x[:end]; fl=min(int(0.01*sr),len(y)); y[-fl:]*=np.linspace(1,0,fl)
    open(f+'.peak','w').write(str(np.abs(y).max()))
    np.save(f[:-4]+'.npy',y)
# one gain per patch so the notes keep their relative levels
for tag in ('S1','S2','VdLead','Juno'):
    fs=sorted(glob.glob(f'/home/claude/render/c2c/{tag}_*.npy'))
    if not fs: continue
    g=0.89/max(np.abs(np.load(f)).max() for f in fs)
    for f in fs:
        y=np.clip(np.load(f)*g,-1,1); w=wave.open(f[:-4]+'.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((y*32767).astype('<i2').tobytes()); w.close()
