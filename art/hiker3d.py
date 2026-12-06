# 全 3D 試作的登山客模型（art/hiker3d.glb）。重做：blender -b --python art/hiker3d.py -- art/hiker3d.glb
import bpy, bmesh, sys, math
from mathutils import Vector
out = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
def srgb(h): 
    c = [int(h[i:i+2], 16) / 255 for i in (1, 3, 5)]
    return tuple(((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1,)
K = dict(hat='#d9c08a', hatD='#b79c62', band='#6b4a30', skin='#eebf98', hair='#4a3122', shirtD='#7a2420', pack='#6f8048', packD='#566638', packL='#8c9a5a', strap='#3f4a2a', buckle='#c9b27a',
         roll='#ee8a3a', rollD='#c0652a', bottle='#6f9fd0', white='#f4f4f0', cup='#c8ccd2', pant='#c9ad74', pantD='#a88c58', belt='#5f3820', boot='#8a5230', bootL='#a96a40', sole='#4a2c1a', eye='#2a1c14')
K = {k: srgb(v) for k, v in K.items()}
# ---------- body: one continuous skin over a stick skeleton (A-pose). Blender: Z up, -Y front, +X = character's left
SV = [('pelvis',(0,0,0.97),0.125,None),('waist',(0,0,1.12),0.112,'pelvis'),('chest',(0,0,1.32),0.14,'waist'),('nb',(0,0,1.455),0.062,'chest'),('neck',(0,0,1.53),0.048,'nb')]
for s, n in ((1,'L'),(-1,'R')):
    SV += [(n+'hip',(s*0.092,0,0.9),0.098,'pelvis'),(n+'th',(s*0.096,0,0.72),0.086,n+'hip'),(n+'knee',(s*0.098,-0.005,0.5),0.064,n+'th'),(n+'calf',(s*0.099,0.008,0.36),0.068,n+'knee'),(n+'ank',(s*0.1,0.01,0.12),0.052,n+'calf'),
           (n+'heel',(s*0.1,0.02,0.055),0.052,n+'ank'),(n+'ball',(s*0.1,-0.1,0.05),0.05,n+'heel'),(n+'toe',(s*0.1,-0.175,0.04),0.038,n+'ball'),
           (n+'sh',(s*0.185,0,1.4),0.074,'chest'),(n+'ua',(s*0.27,0,1.3),0.06,n+'sh'),(n+'el',(s*0.355,0,1.2),0.05,n+'ua'),(n+'fa',(s*0.425,0,1.105),0.047,n+'el'),(n+'wr',(s*0.495,0,1.01),0.036,n+'fa'),
           (n+'palm',(s*0.53,0,0.96),0.04,n+'wr'),(n+'tip',(s*0.565,0,0.905),0.028,n+'palm'),(n+'thumb',(s*0.53,-0.055,0.925),0.017,n+'palm')]
idx = {j[0]:i for i, j in enumerate(SV)}
me = bpy.data.meshes.new('body'); me.from_pydata([j[1] for j in SV], [(idx[j[3]], idx[j[0]]) for j in SV if j[3]], []); me.update()
ob = bpy.data.objects.new('Hiker', me); bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
sk = ob.modifiers.new('skin', 'SKIN'); sk.branch_smoothing = 0.6; ss = ob.modifiers.new('sub', 'SUBSURF'); ss.levels = 2
for i, j in enumerate(SV):
    v = me.skin_vertices[0].data[i]; v.radius = (j[2], j[2]); v.use_root = (j[0] == 'pelvis')
ss.levels = 1
bpy.ops.object.modifier_apply(modifier='skin'); bpy.ops.object.modifier_apply(modifier='sub')
me = ob.data
for v in me.vertices:   # torso is wider than deep
    x, y, z = v.co
    if abs(x) < 0.24 and 0.8 < z < 1.5: v.co.y = y * (0.8 if z > 1.05 else 0.88)
ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); uvl = me.uv_layers.new(name='UVMap')
mat0 = bpy.data.materials.new('flat'); mat1 = bpy.data.materials.new('plaid'); me.materials.append(mat0); me.materials.append(mat1)
# plaid tile
img = bpy.data.images.new('plaid', 64, 64); px = []
ca_, cb_, cc_ = srgb('#c23a2c'), srgb('#7a2420'), srgb('#2c1614')
for yy in range(64):
    for xx in range(64):
        a, b = xx >= 32, yy >= 32; c = cc_ if (a and b) else (cb_ if (a or b) else ca_)
        if xx % 32 == 0 or yy % 32 == 0: c = tuple(v * 0.8 for v in c[:3]) + (1,)
        px += [c[0] ** (1 / 2.2), c[1] ** (1 / 2.2), c[2] ** (1 / 2.2), 1]
img.pixels = px; img.pack()
mat1.use_nodes = True; nt = mat1.node_tree; tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = img
bs = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]; nt.links.new(tx.outputs['Color'], bs.inputs['Base Color'])
def region(p):
    x, y, z = p; ax = abs(x)
    arm_t = (ax - 0.185) / (0.495 - 0.185)                       # 0 at shoulder, 1 at wrist
    if z > 1.5: return 'skin'
    if ax > 0.2 and z < 1.45:
        if arm_t > 1.0: return 'skin'
        if arm_t > 0.93: return 'shirtD'
        return 'shirt'
    if z > 1.44: return 'shirtD' if z < 1.475 else 'skin'
    if z > 1.02: return 'shirt'
    if z > 0.985: return 'belt'
    if z > 0.2: return 'pant' if z > 0.24 else 'pantD'
    if z > 0.03: return 'boot' if z < 0.15 else 'bootL'
    return 'sole'
SH, WR = {1: Vector((0.185, 0, 1.4)), -1: Vector((-0.185, 0, 1.4))}, {1: Vector((0.495, 0, 1.01)), -1: Vector((-0.495, 0, 1.01))}
def shirt_uv(p):
    x, y, z = p
    if abs(x) > 0.2 and z < 1.45:
        s = 1 if x > 0 else -1; ax = (WR[s] - SH[s]); L = ax.length; ax = ax / L; d = Vector(p) - SH[s]; t = d.dot(ax); r = d - ax * t
        e1 = Vector((0, 1, 0)); e2 = ax.cross(e1)
        return (math.atan2(r.dot(e2), r.dot(e1)) / (2 * math.pi)) * 3, t / 0.11
    return (math.atan2(x, -y) / (2 * math.pi)) * 8, z / 0.11
for poly in me.polygons:
    c = poly.center; rg = region(c); poly.use_smooth = True
    if rg == 'shirt':
        poly.material_index = 1; us = [shirt_uv(me.vertices[me.loops[l].vertex_index].co) for l in poly.loop_indices]; u0 = us[0][0]
        for l, (u, v) in zip(poly.loop_indices, us):
            per = 3 if abs(c.x) > 0.2 and c.z < 1.45 else 8
            while u - u0 > per / 2: u -= per
            while u0 - u > per / 2: u += per
            uvl.data[l].uv = (u, v); ca.data[l].color = (1, 1, 1, 1)
    else:
        for l in poly.loop_indices: ca.data[l].color = K[rg]; uvl.data[l].uv = (0.25, 0.25)
# ---------- armature
BJ = [('Hips',(0,0,0.97),None),('Spine',(0,0,1.1),'Hips'),('Chest',(0,0,1.3),'Spine'),('Neck',(0,0,1.46),'Chest'),('Head',(0,0,1.54),'Neck'),('HeadTop',(0,0,1.74),'Head')]
for s, n in ((1,'Left'),(-1,'Right')):
    BJ += [(n+'UpLeg',(s*0.092,0,0.9),'Hips'),(n+'Leg',(s*0.098,-0.005,0.5),n+'UpLeg'),(n+'Foot',(s*0.1,0.01,0.12),n+'Leg'),(n+'Toe',(s*0.1,-0.17,0.04),n+'Foot'),
           (n+'Shoulder',(s*0.06,0,1.4),'Chest'),(n+'Arm',(s*0.185,0,1.4),n+'Shoulder'),(n+'ForeArm',(s*0.355,0,1.2),n+'Arm'),(n+'Hand',(s*0.495,0,1.01),n+'ForeArm'),(n+'HandTip',(s*0.565,0,0.905),n+'Hand')]
ad = bpy.data.armatures.new('rig'); ar = bpy.data.objects.new('Rig', ad); bpy.context.scene.collection.objects.link(ar)
bpy.context.view_layer.objects.active = ar; bpy.ops.object.mode_set(mode='EDIT')
kids = {}
for j in BJ:
    if j[2]: kids.setdefault(j[2], []).append(j)
eb = {}
for j in BJ:
    if j[0] not in kids: continue
    ch = [c for c in kids[j[0]] if not ('UpLeg' in c[0] or 'Shoulder' in c[0])] or kids[j[0]]
    b = ad.edit_bones.new(j[0]); b.head = j[1]; b.tail = ch[0][1]; eb[j[0]] = b
for j in BJ:
    if j[0] in eb and j[2] in eb: eb[j[0]].parent = eb[j[2]]
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); ar.select_set(True); bpy.context.view_layer.objects.active = ar
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
# ---------- gear: each piece rides one bone
parts = []
def prim(kind, loc, scale, col, bone, rot=(0, 0, 0), sub=1, seg=10):
    if kind == 'sphere': bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=8, radius=1)
    elif kind == 'cube': bpy.ops.mesh.primitive_cube_add(size=2)
    else: bpy.ops.mesh.primitive_cylinder_add(vertices=seg, radius=1, depth=2)
    o = bpy.context.active_object; o.scale = scale; o.rotation_euler = rot; o.location = loc
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if kind != 'sphere':
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(scale) * 0.3, segments=1, affect='EDGES'); bm.to_mesh(o.data); bm.free()
    if sub: m = o.modifiers.new('s', 'SUBSURF'); m.levels = sub; bpy.ops.object.modifier_apply(modifier='s')
    c = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); u = o.data.uv_layers.new(name='UVMap')
    for l in o.data.loops: c.data[l.index].color = K[col]; u.data[l.index].uv = (0.25, 0.25)
    for p in o.data.polygons: p.use_smooth = True
    o.data.materials.append(mat0); g = o.vertex_groups.new(name=bone); g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE'); parts.append(o); return o
HX = math.pi / 2
prim('sphere', (0, 0, 1.61), (0.108, 0.112, 0.122), 'skin', 'Head', seg=12)
prim('sphere', (0, 0.022, 1.635), (0.114, 0.112, 0.112), 'hair', 'Head', seg=12)
for s in (1, -1):
    prim('sphere', (s * 0.108, 0.005, 1.6), (0.016, 0.022, 0.03), 'skin', 'Head', sub=0, seg=8)
    prim('sphere', (s * 0.042, -0.1, 1.615), (0.013, 0.008, 0.02), 'eye', 'Head', sub=0, seg=8)
prim('sphere', (0, -0.112, 1.59), (0.014, 0.014, 0.014), 'skin', 'Head', sub=0, seg=8)
prim('cyl', (0, 0, 1.7), (0.27, 0.27, 0.012), 'hat', 'Head', seg=14)
prim('sphere', (0, 0, 1.725), (0.132, 0.132, 0.1), 'hat', 'Head', seg=12)
prim('cyl', (0, 0, 1.722), (0.136, 0.136, 0.016), 'band', 'Head', sub=0, seg=14)
prim('cyl', (0, 0, 1.462), (0.078, 0.07, 0.022), 'shirtD', 'Neck', sub=0, seg=14)
prim('cyl', (0, 0, 1.005), (0.14, 0.112, 0.022), 'belt', 'Hips', sub=0, seg=16)
prim('cube', (0, -0.118, 1.005), (0.022, 0.008, 0.02), 'buckle', 'Hips', sub=0)
prim('cube', (0, 0.215, 1.2), (0.17, 0.115, 0.235), 'pack', 'Chest', sub=1)
prim('cube', (0, 0.22, 1.39), (0.165, 0.12, 0.075), 'packL', 'Chest', sub=1)
prim('cube', (0, 0.335, 1.1), (0.105, 0.035, 0.095), 'packD', 'Chest', sub=1)
prim('cyl', (0, 0.215, 1.525), (0.085, 0.085, 0.26), 'roll', 'Chest', rot=(0, HX, 0), seg=14)
for s in (1, -1):
    prim('cyl', (s * 0.262, 0.215, 1.525), (0.05, 0.05, 0.006), 'rollD', 'Chest', rot=(0, HX, 0), sub=0, seg=12)
    prim('cyl', (s * 0.11, 0.215, 1.525), (0.09, 0.09, 0.014), 'strap', 'Chest', rot=(0, HX, 0), sub=0, seg=14)
    prim('cube', (s * 0.085, 0.335, 1.25), (0.014, 0.008, 0.2), 'strap', 'Chest', sub=0)
    prim('cube', (s * 0.085, 0.342, 1.17), (0.02, 0.008, 0.016), 'buckle', 'Chest', sub=0)
    prim('cube', (s * 0.1, -0.108, 1.3), (0.024, 0.012, 0.15), 'packD', 'Chest', sub=0)
    prim('cube', (s * 0.1, 0.0, 1.455), (0.024, 0.11, 0.012), 'packD', 'Chest', sub=0)
    prim('cyl', (s * 0.099, 0.008, 0.2), (0.064, 0.064, 0.03), 'bootL', ('Left' if s > 0 else 'Right') + 'Leg', sub=0, seg=12)
    prim('cube', (s * 0.1, -0.045, 0.012), (0.054, 0.125, 0.014), 'sole', ('Left' if s > 0 else 'Right') + 'Foot', sub=1)
    prim('cube', (s * 0.155, 0.01, 0.62), (0.012, 0.05, 0.06), 'pantD', ('Left' if s > 0 else 'Right') + 'UpLeg', sub=1)
prim('cube', (0, -0.11, 1.33), (0.1, 0.008, 0.012), 'packD', 'Chest', sub=0)
prim('cyl', (-0.2, 0.2, 1.1), (0.04, 0.04, 0.09), 'bottle', 'Chest', seg=10)
prim('cyl', (-0.2, 0.2, 1.205), (0.02, 0.02, 0.018), 'white', 'Chest', sub=0, seg=8)
prim('cyl', (0.205, 0.28, 0.985), (0.042, 0.042, 0.04), 'cup', 'Chest', seg=10)
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
ob.select_set(True); bpy.context.view_layer.objects.active = ob; bpy.ops.object.join()
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_skins=True, export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
print('TRIS', sum(len(p.vertices) - 2 for p in ob.data.polygons), 'VERTS', len(ob.data.vertices), 'BONES', len(ad.bones))
