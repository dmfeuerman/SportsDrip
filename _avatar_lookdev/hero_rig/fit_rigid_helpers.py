import math
import numpy as np
def euler_deg(r):
    x, y, z = [math.radians(a) for a in r]
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rx @ Ry @ Rz
def holder(P, spec):
    s = spec.get("scale", 1); s = np.array([s, s, s] if isinstance(s, (int, float)) else s, float)
    return (P * s) @ euler_deg(spec.get("rotation", [0, 0, 0])).T + np.array(spec.get("position", [0, 0, 0]))
