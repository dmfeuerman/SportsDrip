import bpy, numpy as np, math, sys
LD="/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
sys.path.insert(0,LD); import eye_common as E
def shrink(name,k):
    o=bpy.data.objects[name]; M=np.array(o.matrix_world); Mi=np.linalg.inv(M)
    for kb in o.data.shape_keys.key_blocks:
        n=len(kb.data); a=np.zeros(n*3); kb.data.foreach_get("co",a); a=a.reshape(-1,3)
        w=a@M[:3,:3].T+M[:3,3]
        sx=np.where(w[:,0]>=0,1.0,-1.0)
        C=np.c_[E.C_NEW[0]*sx,np.full(n,E.C_NEW[1]),np.full(n,E.C_NEW[2])]
        d=w-C; r=np.linalg.norm(d,axis=1); u=d/r[:,None]
        f=np.array([0,-1.0,0]); cos=np.clip(u@f,-1,1); th=np.arccos(cos)
        perp=u-cos[:,None]*f; pl=np.linalg.norm(perp,axis=1); perp/=np.maximum(pl,1e-12)[:,None]
        th2=th*k; u2=np.cos(th2)[:,None]*f+np.sin(th2)[:,None]*perp
        w2=C+u2*r[:,None]
        kb.data.foreach_set("co",(w2@Mi[:3,:3].T+Mi[:3,3]).ravel())
    b=np.zeros(len(o.data.vertices)*3); o.data.shape_keys.key_blocks[0].data.foreach_get("co",b); o.data.vertices.foreach_set("co",b); o.data.update()
shrink("Iris.002",IRIS_K); shrink("Pupils.002",PUPIL_K)
