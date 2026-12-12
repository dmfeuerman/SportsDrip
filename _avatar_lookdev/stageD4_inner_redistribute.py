import bpy, numpy as np, sys, importlib
LD = "/Users/dylanfeuerman/Documents/School/new folder/sportdrip/_avatar_lookdev"
if LD not in sys.path:
    sys.path.insert(0, LD)
import eye_common as E
importlib.reload(E)
RT = bpy.app.driver_namespace['RT']
S = RT['Sculpt']("Head_oval.002")
me = S.me
isnew = np.zeros(S.n, np.int32); me.attributes["refpass_new"].data.foreach_get("value", isnew); new = isnew == 1
Ei = S.E
log = {}
S_IN = 0.9
phs = np.linspace(-np.pi, np.pi, 4001)
rc = E.almond_r(phs) + S_IN * E.zone_D(phs, **E.LID_D)
pts = np.c_[E.Q[0] + rc * np.cos(phs), E.Q[1] + rc * np.sin(phs)]
seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
cum = np.concatenate([[0], np.cumsum(seg)]); L = cum[-1]
P = S.P.copy()
for side in (1, -1):
    inner = new & S.boundary & (P[:, 0] * side > 0)
    idx = np.where(inner)[0]
    iset = set(idx.tolist())
    adj = {}
    for a, b in Ei:
        if a in iset and b in iset:
            adj.setdefault(a, []).append(b); adj.setdefault(b, []).append(a)
    start = idx[0]; order = [start]; prev = None; cur = start
    while True:
        nx = [w for w in adj.get(cur, []) if w != prev and w not in order[-3:]]
        if not nx or nx[0] == start: break
        prev, cur = cur, nx[0]; order.append(cur)
        if len(order) > len(idx) + 5: break
    order = np.array(order)
    C = E.C_NEW * np.array([side, 1, 1])
    d = P[order] - C; rho = np.linalg.norm(d, axis=1)
    u = d / rho[:, None] * np.array([side, 1, 1])
    al, be = E.dir_to_angles(u)
    _, ph = E.polar(al, be)
    phu = np.unwrap(ph)
    direction = 1 if phu[-1] > phu[0] else -1
    s0 = np.interp(((ph[0] + np.pi) % (2 * np.pi)) - np.pi, phs, cum)
    B = len(order)
    target_s = (s0 + direction * L * np.arange(B) / B) % L
    new_ph = np.interp(target_s, cum, phs)
    r_new = E.almond_r(new_ph) + S_IN * E.zone_D(new_ph, **E.LID_D)
    a2 = E.Q[0] + r_new * np.cos(new_ph); b2 = E.Q[1] + r_new * np.sin(new_ph)
    rr = E.rho_lid(np.full(B, S_IN), new_ph) - 0.0006
    dirs = E.omega(a2, b2); dirs[:, 0] *= side
    P[order] = C + dirs * rr[:, None]
    log[f"side{side}"] = dict(inner=int(len(idx)), ordered=int(B), dir=direction)
S.P = P
S.commit()
