# Builds Chiclet's stylized village kids from the Quaternius Universal Base Characters (CC0).
# (Helpers adapted from 7 Guti's tools/blender/build_characters.py.)
#
#   blender -b --factory-startup --python tools/blender/build_kids.py -- <quaternius folder> <output folder> [girl|boy|anims|all]
#
# For each base body it:
#   * stylizes it into a kid: bigger head (with eyes, brows and hair), slimmer, softer limbs and torso,
#   * cuts clothes out of the body surface (they bend exactly like the body): tee, ganji, collar, half-pant,
#     knee shorts, trousers, sneakers, chappals; builds frock / kameez skirts, a lungi, a gamcha and a dupatta,
#   * rebinds the pack's hairstyles to the skeleton (scaled with the head),
#   * exports ONE GLB per body with all pieces. The game picks pieces per character, colours and patterns them.
# The animation clips (Universal Animation Library) go to anims.glb.
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
Q, OUT = args[0], args[1]
UBC = os.path.join(Q, 'UBC', 'Universal Base Characters[Standard]')
BASE = os.path.join(UBC, 'Base Characters', 'Godot - UE')
HAIR = os.path.join(UBC, 'Hairstyles', 'Rigged to Head Bone', 'glTF (Godot -Unreal)')
TEX = os.path.join(UBC, 'Base Characters', 'Textures')
UAL = os.path.join(Q, 'UAL', 'Universal Animation Library[Standard]', 'Unreal-Godot', 'UAL1_Standard.glb')
os.makedirs(OUT, exist_ok=True)

GOLD = (0.83, 0.62, 0.2, 1)


def log(*a):
    print('[build]', *a, flush=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_gltf(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in list(new):
        if o.name.startswith('Icosphere'):
            bpy.data.objects.remove(o, do_unlink=True)
            new.remove(o)
    return new


def set_active(o):
    for s in bpy.context.selected_objects:
        s.select_set(False)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)


def apply_mods(o):
    set_active(o)
    for m in list(o.modifiers):
        if m.type == 'ARMATURE':
            continue
        bpy.ops.object.modifier_apply(modifier=m.name)


def material(name, color, metal=0.0, rough=0.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = color
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    return m


def vcol_material(name, metal=0.0, rough=0.8):
    # base colour comes from the mesh's colour attribute
    m = material(name, (1, 1, 1, 1), metal, rough)
    nt = m.node_tree
    a = nt.nodes.new('ShaderNodeVertexColor')
    a.layer_name = 'Col'
    nt.links.new(a.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    return m


def bind(obj, arm, groups):
    """Skin a new object to the armature. groups: callable(world_pos) -> {bone: weight}"""
    obj.parent = arm
    obj.matrix_parent_inverse = arm.matrix_world.inverted()
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    vg = {}
    mw = obj.matrix_world
    for v in obj.data.vertices:
        for b, w in groups(mw @ v.co).items():
            if w <= 0:
                continue
            if b not in vg:
                vg[b] = obj.vertex_groups.new(name=b)
            vg[b].add([v.index], w, 'REPLACE')


class Body:
    def __init__(self, arm, body):
        self.arm, self.body = arm, body
        self.mw = body.matrix_world.copy()
        self.bones = {b.name: (arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local) for b in arm.data.bones}
        me = body.data
        self.gname = {g.index: g.name for g in body.vertex_groups}
        self.pos = [self.mw @ v.co for v in me.vertices]
        self.dom, self.t = [], []
        for v, p in zip(me.vertices, self.pos):
            best, bw = None, 0
            for g in v.groups:
                if g.weight > bw:
                    best, bw = self.gname[g.group], g.weight
            self.dom.append(best)
            if best in self.bones:
                h, t = self.bones[best]
                d = t - h
                self.t.append(max(-1, min(2, (p - h).dot(d) / max(d.length_squared, 1e-9))))
            else:
                self.t.append(0)
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.transform(self.mw)
        self.bvh = BVHTree.FromBMesh(bm)
        bm.free()

    def bone(self, n):
        return self.bones[n]

    # ---- clothing cut from the body surface
    def piece(self, name, spec, offset, mat, thick=0.004, extra=None, border=None, smooth=0):
        """spec: {bone: (t0, t1)}; extra(i, pos) -> bool can veto a vertex"""
        sel = set()
        for i, (b, t, p) in enumerate(zip(self.dom, self.t, self.pos)):
            if b in spec and spec[b][0] <= t <= spec[b][1] and (extra is None or extra(i, p)):
                sel.add(i)
        o = self.body.copy()
        o.data = self.body.data.copy()
        o.name = name
        o.data.name = name
        bpy.context.collection.objects.link(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        bm.normal_update()
        normals = [v.normal.copy() for v in bm.verts]
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(v.index in sel for v in f.verts)], context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        for v in bm.verts:
            pass
        bm.to_mesh(o.data)
        bm.free()
        # push outwards along the body normals (normals are in mesh space, same as co)
        me = o.data
        kept = {}
        # map back by position (indices changed after delete): rebuild from original normals via nearest original vertex
        orig = self.body.data.vertices
        kd = __import__('mathutils').kdtree.KDTree(len(orig))
        for v in orig:
            kd.insert(v.co, v.index)
        kd.balance()
        for v in me.vertices:
            _, idx, _ = kd.find(v.co)
            v.co = v.co + normals[idx] * offset
        o.data.materials.clear()
        o.data.materials.append(mat)
        if smooth:  # fabric does not follow every muscle: blur the surface, keeping its volume
            ls = o.modifiers.new('Lap', 'LAPLACIANSMOOTH'); ls.lambda_factor = smooth; ls.iterations = 6
            ls.use_volume_preserve = True; ls.use_normalized = True
            bpy.context.view_layer.objects.active = o
            while o.modifiers[0].name != 'Lap':
                bpy.ops.object.modifier_move_up(modifier='Lap')
            apply_mods(o)
        if border:  # colour the open edges before the solidify closes them
            add_border_colour(o, *border)
        if thick > 0:
            s = o.modifiers.new('Solidify', 'SOLIDIFY')
            s.thickness = thick
            s.offset = -1
            s.use_rim = True
            # keep the armature modifier last
            bpy.context.view_layer.objects.active = o
            while o.modifiers[0].name != 'Solidify':
                bpy.ops.object.modifier_move_up(modifier='Solidify')
            apply_mods(o)
        if not o.data.polygons:
            log('WARNING empty piece', name)
        return o

    def cutout(self, name, spec):
        """A copy of the body with the faces in spec removed (skin hidden under long clothes, so legs never poke
        through a saree or skirt). Uses the body's own material."""
        gone = {i for i, (b, t) in enumerate(zip(self.dom, self.t)) if b in spec and spec[b][0] <= t <= spec[b][1]}
        o = self.body.copy(); o.data = self.body.data.copy(); o.name = name; o.data.name = name
        bpy.context.collection.objects.link(o)
        bm = bmesh.new(); bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.index in gone for v in f.verts)], context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(o.data); bm.free()
        return o

    def front_sign(self):
        return -1.0  # characters face -Y in Blender after the glTF import

    def surface(self, origin, direction):
        loc, n, i, d = self.bvh.ray_cast(origin, direction.normalized())
        return loc, n

    def radius_at(self, z, bones, axis):
        vals = [abs(p[axis] - 0) for b, p in zip(self.dom, self.pos) if b in bones and abs(p.z - z) < 0.02]
        return max(vals) if vals else 0.15


def skirt(B, name, z_top, z_hem, mat, colour, flare, legs_follow=0.5, rings=14, seg=36, margin=0.03):
    """A skirt / saree: an elliptic tube from the waist to the hem that clears the hips, coloured per vertex."""
    bones = {'pelvis', 'spine_01', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'}
    cy = B.bone('pelvis')[0].y
    prof = []
    for r in range(rings + 1):
        s = r / rings
        z = z_top + (z_hem - z_top) * s
        # every body vertex at this height counts (the arms are far above in the T-pose), so the hips never poke out
        pts = [(p.x, p.y - cy) for p in B.pos if abs(p.z - z) < 0.03 and abs(p.x) < 0.4]
        rx = max([abs(x) for x, _ in pts] or [0.15]) + margin
        ry = max([abs(y) for _, y in pts] or [0.12]) + margin
        prof.append((z, rx, ry))
    # never narrower than the widest point above (cloth falls straight from the hips), plus the flare
    bm = bmesh.new()
    rows = []
    mx_x = mx_y = 0
    for r, (z, rx, ry) in enumerate(prof):
        s = r / rings
        mx_x, mx_y = max(mx_x, rx), max(mx_y, ry)
        ax = max(rx, mx_x) * (1 + flare * s * s)
        ay = max(ry, mx_y) * (1 + flare * 0.8 * s * s)
        row = [bm.verts.new((math.cos(a) * ax, cy + math.sin(a) * ay, z)) for a in [2 * math.pi * k / seg for k in range(seg)]]
        rows.append(row)
    for r in range(rings):
        for k in range(seg):
            a, b = rows[r][k], rows[r][(k + 1) % seg]
            c, d = rows[r + 1][(k + 1) % seg], rows[r + 1][k]
            bm.faces.new((a, d, c, b))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    # colours
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        ca.data[v.index].color = colour(v.co, (z_top - v.co.z) / (z_top - z_hem))
    me.color_attributes.active_color = ca
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    s = o.modifiers.new('Solidify', 'SOLIDIFY'); s.thickness = 0.006; s.offset = -1
    apply_mods(o)
    lx = B.bone('thigh_l')[0].x

    def w(p):
        s = max(0.0, min(1.0, (z_top - p.z) / (z_top - z_hem)))
        side = max(0.0, min(1.0, 0.5 + (p.x / abs(lx or 0.1)) * 0.5))  # 1 at the left leg, 0 at the right
        f = legs_follow * s
        top = 1 - f
        if s < 0.08:  # the waistband rides on the lower spine
            return {'spine_01': 0.5 * (1 - s / 0.08), 'pelvis': 0.5 + 0.5 * s / 0.08}
        return {'pelvis': top, 'thigh_l': f * side, 'thigh_r': f * (1 - side)}
    bind(o, B.arm, w)
    return o


def ribbon(B, name, pts, width, mat, base, border, offset=0.03):
    """A band of cloth through the given points, pulled onto the body surface (the saree's pallu)."""
    from mathutils import geometry
    curve = [Vector(p) for p in pts]
    # resample along the polyline
    dense = []
    for i in range(len(curve) - 1):
        a, b = curve[i], curve[i + 1]
        n = max(2, int((b - a).length / 0.03))
        for k in range(n):
            dense.append(a.lerp(b, k / n))
    dense.append(curve[-1])
    bm = bmesh.new()
    cols = []
    U = [0, 0.08, 0.1, 0.5, 0.9, 0.92, 1]
    rows = []
    for i, p in enumerate(dense):
        t = (dense[min(i + 1, len(dense) - 1)] - dense[max(i - 1, 0)]).normalized()
        # outward = away from the body centre line, upward over the shoulder
        c = Vector((0, B.bone('spine_03')[0].y, p.z))
        out = (p - c); out.z = 0
        if p.z > B.bone('spine_03')[1].z - 0.03:
            out += Vector((0, 0, 3 * (p.z - B.bone('spine_03')[1].z + 0.05)))
        out.normalize()
        side = t.cross(out).normalized()
        row = []
        for u in U:
            row.append(bm.verts.new(p + side * (u - 0.5) * width))
            cols.append(border if (u < 0.09 or u > 0.91) else base)
        rows.append(row)
    for i in range(len(rows) - 1):
        for j in range(len(U) - 1):
            bm.faces.new((rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(cols):
        ca.data[i].color = c
    me.color_attributes.active_color = ca
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    # pull onto the body, keep a gap, then give it thickness
    sw = o.modifiers.new('Shrink', 'SHRINKWRAP'); sw.target = B.body; sw.wrap_method = 'NEAREST_SURFACEPOINT'; sw.wrap_mode = 'OUTSIDE_SURFACE'; sw.offset = offset
    sm = o.modifiers.new('Smooth', 'SMOOTH'); sm.factor = 0.6; sm.iterations = 6
    s = o.modifiers.new('Solidify', 'SOLIDIFY'); s.thickness = 0.005; s.offset = -1
    apply_mods(o)
    # weights: copy the nearest body vertex's weights
    transfer_weights(B, o)
    return o


def transfer_weights(B, o, only=None):
    from mathutils import kdtree
    kd = kdtree.KDTree(len(B.pos))
    for i, p in enumerate(B.pos):
        kd.insert(p, i)
    kd.balance()
    bverts = B.body.data.vertices
    o.parent = B.arm
    o.matrix_parent_inverse = B.arm.matrix_world.inverted()
    mod = o.modifiers.new('Armature', 'ARMATURE'); mod.object = B.arm
    vg = {}
    mw = o.matrix_world
    for v in o.data.vertices:
        p = mw @ v.co
        near = kd.find_n(p, 4)
        acc = {}
        tot = 0
        for co, idx, dist in near:
            wt = 1 / (dist + 1e-4)
            tot += wt
            for g in bverts[idx].groups:
                nm = B.gname[g.group]
                if only and nm not in only:
                    continue
                acc[nm] = acc.get(nm, 0) + g.weight * wt
        for nm, wv in acc.items():
            if nm not in vg:
                vg[nm] = o.vertex_groups.new(name=nm)
            vg[nm].add([v.index], wv / tot, 'REPLACE')


def mesh_obj(name, geom_fn, mat):
    bm = bmesh.new()
    geom_fn(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat)
    return o


def torus(bm, center, axis, R, r, seg=28, sides=8):
    axis = axis.normalized()
    q = Vector((0, 0, 1)).rotation_difference(axis)
    res = bmesh.ops.create_cone  # noqa (not used)
    rows = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        c = Vector((math.cos(a) * R, math.sin(a) * R, 0))
        rad = Vector((math.cos(a), math.sin(a), 0))
        row = []
        for j in range(sides):
            b = 2 * math.pi * j / sides
            p = c + rad * math.cos(b) * r + Vector((0, 0, math.sin(b) * r))
            row.append(bm.verts.new(center + q @ p))
        rows.append(row)
    for i in range(seg):
        for j in range(sides):
            a, b = rows[i][j], rows[i][(j + 1) % sides]
            c, d = rows[(i + 1) % seg][(j + 1) % sides], rows[(i + 1) % seg][j]
            bm.faces.new((a, b, c, d))


def ball(bm, center, r, sx=1, sy=1, sz=1):
    m = Matrix.Translation(center) @ Matrix.Diagonal((r * sx, r * sy, r * sz, 1))
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=1, matrix=m)


def disc(bm, center, normal, r, h):
    q = Vector((0, 0, 1)).rotation_difference(normal.normalized())
    m = Matrix.Translation(center) @ q.to_matrix().to_4x4()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=r, radius2=r, depth=h, matrix=m)


# ---------------------------------------------------------------------------------------------------------------
def rebind_hair(file, arm, name):
    objs = import_gltf(os.path.join(HAIR, file))
    hair = [o for o in objs if o.type == 'MESH'][0]
    old_arm = [o for o in objs if o.type == 'ARMATURE'][0]
    mw = hair.matrix_world.copy()
    hair.parent = arm
    hair.matrix_world = mw
    for m in hair.modifiers:
        if m.type == 'ARMATURE':
            m.object = arm
    bpy.data.objects.remove(old_arm, do_unlink=True)
    hair.name = name
    return hair


def shrink_textures(size=1024):
    for img in bpy.data.images:
        if img.size[0] > size:
            img.scale(size, size)


def export(path, anims=False):
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_animations=anims, export_skins=True, export_yup=True,
        # Draco is not used: this PC's application-control policy blocks Blender's Draco DLL.
        # tools/compress_models.sh compresses the files afterwards with meshoptimizer instead.
        export_draco_mesh_compression_enable=False,
        export_image_format='JPEG', export_jpeg_quality=86, export_vertex_color='ACTIVE',
        export_extras=False)
    log('wrote', path, os.path.getsize(path) // 1024, 'KB')
def add_border_colour(o, base, border, width):
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me)
    edge_verts = [v.co.copy() for e in bm.edges if e.is_boundary for v in e.verts]
    bm.free()
    from mathutils import kdtree
    kd = kdtree.KDTree(len(edge_verts))
    for i, p in enumerate(edge_verts):
        kd.insert(p, i)
    kd.balance()
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        _, _, d = kd.find(v.co)
        ca.data[v.index].color = border if d < width else base
    me.color_attributes.active_color = ca



# ---------------------------------------------------------------------------------------------------------------
HEAD_S = 1.42    # how much bigger the head is drawn (the stylized kid look)
EYE_S = 1.0      # eyes a little bigger again inside the bigger head


def ss(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class HeadMap:
    """Scales everything above the neck about the base of the head (smoothly faded in over the neck)."""
    def __init__(self, B):
        self.c = B.bone('Head')[0].copy()
        self.z0, self.z1 = self.c.z - 0.05, self.c.z + 0.02

    def __call__(self, p):
        f = ss(self.z0, self.z1, p.z)
        return self.c + (p - self.c) * (1 + (HEAD_S - 1) * f)


def face_map(B, kind):
    """A younger face: eyes (with their lids) a little bigger, a shorter, rounder lower face, a smaller nose,
    a softer jaw. Returns a function that moves a world-space point; used for the body, eyes and brows alike."""
    eyes = bpy.data.objects['Eyes']
    ev = [eyes.matrix_world @ v.co for v in eyes.data.vertices]
    cs = []
    for sx in (1, -1):
        side = [p for p in ev if p.x * sx > 0]
        c = sum(side, Vector()) / len(side)
        r = max((p - c).length for p in side)
        cs.append((c, r))
    ez = sum(c.z for c, _ in cs) / 2
    head = [p for b, p in zip(B.dom, B.pos) if b == 'Head']
    chin = min(p.z for p in head)
    hy = B.bone('Head')[0].y
    mid = [p for p in head if abs(p.x) < 0.01 and p.z < ez - 0.01]
    nose = min(mid, key=lambda p: p.y)
    jaw = 0.1 if kind == 'Male' else 0.05
    lowk = 0.84 if kind == 'Male' else 0.88
    log('face: eye z', round(ez, 3), 'chin', round(chin, 3), 'nose', tuple(round(v, 3) for v in nose), 'eye r', round(cs[0][1], 4))

    def f(p, eyeball=False):
        q = p.copy()
        # nose: smaller and less pointed (pulled back towards the face, narrower)
        dn = Vector(((p.x) / 0.03, (p.y - nose.y) / 0.035, (p.z - nose.z) / 0.03))
        wn = math.exp(-dn.length_squared) if p.y < hy else 0
        q.y += (nose.y + 0.03 - p.y) * 0.32 * wn
        q.x *= 1 - 0.18 * wn
        # lower face: shorter and rounder, softer jaw and chin
        top = ez - 0.034
        if p.z < top and not eyeball:
            s_ = ss(top, chin, p.z)
            front = ss(hy + 0.05, hy - 0.03, p.y)
            q.z = top - (top - q.z) * lowk
            q.x *= (1 - jaw * s_ * s_) * (1 + 0.07 * math.sin(math.pi * min(1, s_ * 1.4)) * front)
        # eyes: everything round each eye (eyeball, lids, lashes) scaled together, fading out
        for c, r in cs:
            d = (p - c).length
            w = 1.0 if eyeball else 1 - ss(r * 1.75, r * 3.4, d)
            if w > 0:
                q = c + (q - c) * (1 + (EYE_S - 1) * w)
        return q
    return f


def stylize(B, kind, boy=False):
    """Turns the athletic adult base into a stylized kid: thinner limbs, a softer, slimmer torso (no superhero
    muscles), a younger face and a bigger head. Vertices only: the skeleton is untouched, so every animation fits."""
    body = B.body
    inv = body.matrix_world.inverted()
    hm = HeadMap(B)
    fm = face_map(B, kind)
    cy = B.bone('spine_02')[0].y
    limb = {'upperarm_l': 0.88, 'upperarm_r': 0.88, 'lowerarm_l': 0.92, 'lowerarm_r': 0.92,
            'thigh_l': 0.97, 'thigh_r': 0.97, 'calf_l': 0.95, 'calf_r': 0.95}
    torso = {'spine_01', 'spine_02', 'spine_03', 'pelvis', 'clavicle_l', 'clavicle_r'}
    depth = 0.86 if kind == 'Male' else 0.92
    if boy:
        chest_lo = B.bone('spine_02')[0].z + 0.02
        chest_hi = B.bone('spine_03')[1].z - 0.02
        mid = [p for b, p in zip(B.dom, B.pos) if abs(p.x) < 0.012 and chest_lo + 0.06 < p.z < chest_hi - 0.06 and p.y < cy]
        plane = (min(p.y for p in mid) if mid else cy - 0.1) + 0.004
        log('boy chest plane', round(plane, 3))
    for i, (b, t, p) in enumerate(zip(B.dom, B.t, B.pos)):
        q = p.copy()
        if b in limb:
            h, tl = B.bone(b)
            axis = h + (tl - h) * max(0.0, min(1.0, t))
            fade = ss(0.0, 0.3, t) if b.startswith(('upperarm', 'thigh')) else 1.0
            k = 1 - (1 - limb[b]) * fade
            q = axis + (p - axis) * k
        elif b in torso:
            q.y = cy + (p.y - cy) * depth            # flatter chest and back
            if kind == 'Male':
                q.x = p.x * (1 - 0.08 * ss(0.05, 0.18, abs(p.x)))  # less bulk at the lats
            if boy:
                # flat chest and narrower hips for the boys built on the female base
                if b in ('spine_02', 'spine_03') and p.y < plane:
                    w = ss(chest_lo, chest_lo + 0.05, p.z) * (1 - ss(chest_hi - 0.04, chest_hi, p.z))
                    q.y = plane + (p.y - plane) * (1 - 0.82 * w)
                if b == 'pelvis':
                    q.x = p.x * 0.93
        elif boy and b in ('thigh_l', 'thigh_r') and t < 0.3:
            q.x = p.x * (0.93 + 0.07 * t / 0.3)
        elif b == 'Head':
            q = fm(q)
        q = hm(q)
        body.data.vertices[i].co = inv @ q
    body.data.update()
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name in ('Eyes', 'Brows'):
            mw, mi = o.matrix_world, o.matrix_world.inverted()
            for v in o.data.vertices:
                v.co = mi @ hm(fm(mw @ v.co, eyeball=o.name == 'Eyes'))
            o.data.update()
    # soften what is left of the muscles: smooth the torso and limbs (never the face, hands or feet)
    soft = body.vertex_groups.new(name='Soft')
    for i, b in enumerate(B.dom):
        if b in torso or b in limb:
            soft.add([i], 1.0, 'REPLACE')
    ls = body.modifiers.new('Lap', 'LAPLACIANSMOOTH'); ls.lambda_factor = 0.5; ls.iterations = 4
    ls.use_volume_preserve = True; ls.use_normalized = True; ls.vertex_group = 'Soft'
    set_active(body)
    while body.modifiers[0].name != 'Lap':
        bpy.ops.object.modifier_move_up(modifier='Lap')
    apply_mods(body)
    g = body.vertex_groups.get('Soft')
    if g: body.vertex_groups.remove(g)
    log('stylized', kind)
    return hm


def scale_hair(hair, hm, puff=1.0):
    mw, mi = hair.matrix_world, hair.matrix_world.inverted()
    c = hm.c + Vector((0, 0, 0.1))
    for v in hair.data.vertices:
        p = mw @ v.co
        if puff != 1.0:  # close-cropped hair sits a little off the scalp, so the skin never shows through
            p = c + (p - c) * puff
        v.co = mi @ hm(p)
    hair.data.update()


def loop_ribbon(B, name, pts, width, offset=0.022):
    """A cloth band (gamcha, dupatta) through pts, pulled onto the body. Plain white: the game patterns it."""
    white = (1, 1, 1, 1)
    o = ribbon(B, name, pts, width, vcol_material('M_' + name, 0, 0.85), white, white, offset)
    return o


LIMB_S = {'thigh_l': 0.8, 'thigh_r': 0.8, 'upperarm_l': 0.88, 'upperarm_r': 0.88}


def shorten_limbs(arm):
    """Kid proportions: shorter legs and arms. The limbs are scaled in pose mode, the meshes are baked in that
    pose, and the pose becomes the new rest pose. The game only uses rotation tracks (and a scaled pelvis track),
    so the animations still fit the shorter bones."""
    meshes = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers)]
    set_active(arm)
    bpy.ops.object.mode_set(mode='POSE')
    for n, s_ in LIMB_S.items():
        arm.pose.bones[n].scale = (s_, s_, s_)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()
    for o in meshes:
        set_active(o)
        if o.data.shape_keys:
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
        mod = [m for m in o.modifiers if m.type == 'ARMATURE'][0]
        bpy.ops.object.modifier_apply(modifier=mod.name)
        m = o.modifiers.new('Armature', 'ARMATURE'); m.object = arm
    set_active(arm)
    bpy.ops.object.mode_set(mode='POSE')
    bpy.ops.pose.select_all(action='SELECT')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    log('shortened limbs')


def build(kind, boy=False, name=None):
    reset()
    objs = import_gltf(os.path.join(BASE, f'Superhero_{kind}_FullBody.gltf'))
    arm = [o for o in objs if o.type == 'ARMATURE'][0]
    body = max((o for o in objs if o.type == 'MESH' and o.parent == arm), key=lambda o: len(o.data.vertices))
    arm.name = 'Rig'
    body.name = 'Body'
    for o in objs:
        if o.type == 'MESH' and o.name.startswith('Eyebrows'):
            o.name = 'Brows'
        if o.type == 'MESH' and o.name.startswith('Eyes'):
            o.name = 'Eyes'
    light = os.path.join(TEX, 'T_Superhero_Female_Light_BaseColor.png' if kind == 'Female' else 'T_Superhero_Male_Ligh.png')
    for n in body.data.materials[0].node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and 'Dark' in n.image.name:
            n.image = bpy.data.images.load(light)
    shorten_limbs(arm)
    B = Body(arm, body)
    hm = stylize(B, kind, boy)
    B = Body(arm, body)  # measure the new shape before cutting clothes from it

    cloth = lambda n: material('M_' + n, (1, 1, 1, 1), 0, 0.85)
    up = lambda a, b: (a, b)
    full = (-1, 2)
    torso = {'pelvis': (0.45, 2), 'spine_01': full, 'spine_02': full, 'spine_03': full, 'clavicle_l': full, 'clavicle_r': full}
    B.piece('Tee', dict(torso, upperarm_l=up(-1, 0.45), upperarm_r=up(-1, 0.45)), 0.02, cloth('Tee'), smooth=0.3)
    B.piece('Ganji', {'pelvis': (0.45, 2), 'spine_01': full, 'spine_02': full, 'spine_03': full}, 0.019, cloth('Ganji'), smooth=0.3,
            extra=lambda i, p: not (abs(p.x) > 0.1 and p.z > B.bone('spine_03')[0].z + 0.05))
    B.piece('Collar', {'neck_01': (-1, 0.3)}, 0.012, cloth('Collar'), thick=0.008)
    B.piece('Sleeves', {'upperarm_l': up(-1, 1.2), 'upperarm_r': up(-1, 1.2), 'lowerarm_l': up(-1, 0.85), 'lowerarm_r': up(-1, 0.85)}, 0.01, cloth('Sleeves'))
    legs_top = {'pelvis': full}
    B.piece('Shorts', dict(legs_top, thigh_l=up(-1, 0.5), thigh_r=up(-1, 0.5)), 0.016, cloth('Shorts'), smooth=0.25)
    B.piece('KneeShorts', dict(legs_top, thigh_l=up(-1, 0.9), thigh_r=up(-1, 0.9)), 0.016, cloth('KneeShorts'), smooth=0.25)
    B.piece('Trousers', dict(legs_top, thigh_l=full, thigh_r=full, calf_l=up(-1, 0.93), calf_r=up(-1, 0.93)), 0.016, cloth('Trousers'), smooth=0.25)
    B.piece('Sneakers', {'foot_l': full, 'foot_r': full, 'ball_l': full, 'ball_r': full, 'calf_l': (0.94, 2), 'calf_r': (0.94, 2)}, 0.02, cloth('Sneakers'), thick=0.012, smooth=0.6)
    B.piece('Sandals', {'foot_l': full, 'foot_r': full, 'ball_l': full, 'ball_r': full}, 0.006, cloth('Sandals'), thick=0.01,
            extra=lambda i, p: p.z < 0.03)

    waist = B.bone('spine_01')[0].z + 0.05
    knee = B.bone('calf_l')[0].z
    ankle = B.bone('foot_l')[0].z + 0.03
    white = lambda co, s: (1, 1, 1, 1)
    if kind == 'Female' and not boy:
        skirt(B, 'Frock', waist, knee + 0.04, vcol_material('M_Frock', 0, 0.85), white, flare=0.7)
        skirt(B, 'Kameez', waist - 0.02, knee - 0.02, vcol_material('M_Kameez', 0, 0.85), white, flare=0.35, legs_follow=0.4)
        B.cutout('BodySkirt', {'thigh_l': (0.1, 0.85), 'thigh_r': (0.1, 0.85)})
    else:
        skirt(B, 'Lungi', waist, ankle + 0.06, vcol_material('M_Lungi', 0, 0.85), white, flare=0.22, legs_follow=0.45, rings=16, margin=0.04)
        B.cutout('BodyLungi', {'thigh_l': full, 'thigh_r': full, 'calf_l': (-1, 0.7), 'calf_r': (-1, 0.7)})

    # gamcha / dupatta: draped round the back of the neck with both ends hanging in front
    s3h, s3t = B.bone('spine_03')
    cl, cr = B.bone('clavicle_l')[1], B.bone('clavicle_r')[1]
    nk = B.bone('neck_01')[0]
    y0 = s3h.y
    f = -1  # front is -y
    def drape(width, low, name, sag=0.0):
        pts = [
            (cl.x * 0.55, y0 + f * 0.14, low),
            (cl.x * 0.62, y0 + f * 0.13, s3h.z + 0.05),
            (cl.x * 0.6, y0 + f * 0.07, s3t.z + 0.03),
            (cl.x * 0.45, y0 + 0.02, s3t.z + 0.07),
            (0, nk.y + 0.07, nk.z + 0.0 - sag),
            (cr.x * 0.45, y0 + 0.02, s3t.z + 0.07),
            (cr.x * 0.6, y0 + f * 0.07, s3t.z + 0.03),
            (cr.x * 0.62, y0 + f * 0.13, s3h.z + 0.05),
            (cr.x * 0.55, y0 + f * 0.14, low),
        ]
        loop_ribbon(B, name, pts, width)
    drape(0.1, s3h.z - 0.12, 'Gamcha')
    if kind == 'Female' and not boy:
        drape(0.18, waist - 0.08, 'Dupatta', 0.02)

    hairs = ['Hair_SimpleParted', 'Hair_BuzzedFemale', 'Hair_Buzzed'] if boy else ['Hair_Long', 'Hair_Buns', 'Hair_SimpleParted'] if kind == 'Female' else ['Hair_SimpleParted', 'Hair_Buzzed']
    for h in hairs:
        scale_hair(rebind_hair(h + '.gltf', arm, h), hm, 1.035 if 'Buzzed' in h else 1.0)

    # the game's toon shading uses colour maps only: drop normal and roughness maps (smaller download)
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        for n in list(m.node_tree.nodes):
            if n.type == 'TEX_IMAGE' and n.image and any(k in n.image.name for k in ('Normal', 'Rough')):
                m.node_tree.nodes.remove(n)
            elif n.type == 'NORMAL_MAP':
                m.node_tree.nodes.remove(n)
    shrink_textures(1024)
    for img in bpy.data.images:
        if 'Hair' in img.name and img.size[0] > 512:
            img.scale(512, 512)
    for o in bpy.data.objects:
        log(o.type, o.name, len(o.data.vertices) if o.type == 'MESH' else '')
    export(os.path.join(OUT, name or ('girl.glb' if kind == 'Female' else 'man.glb')))


def build_anims():
    reset()
    import_gltf(UAL)
    for o in list(bpy.data.objects):
        if o.type == 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    keep = {'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Roll',
            'Punch_Jab', 'Hit_Chest', 'Dance_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Spell_Simple_Shoot',
            'Idle_Talking_Loop', 'Interact'}
    arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    arm.animation_data_create()
    for a in list(bpy.data.actions):
        if a.name not in keep:
            bpy.data.actions.remove(a)
    for a in bpy.data.actions:
        t = arm.animation_data.nla_tracks.new(); t.name = a.name
        t.strips.new(a.name, int(a.frame_range[0]), a)
    arm.animation_data.action = None
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'anims.glb'), export_format='GLB', export_animations=True,
                              export_animation_mode='NLA_TRACKS', export_skins=True, export_yup=True, export_force_sampling=True,
                              export_optimize_animation_size=True)
    log('wrote anims', os.path.getsize(os.path.join(OUT, 'anims.glb')) // 1024, 'KB', len(bpy.data.actions), 'clips')


which = args[2] if len(args) > 2 else 'all'
if which in ('all', 'girl'):
    build('Female')
if which in ('all', 'boy'):
    build('Female', boy=True, name='boy.glb')
if which == 'man':
    build('Male')
if which in ('all', 'anims'):
    build_anims()
