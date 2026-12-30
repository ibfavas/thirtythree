"""Run from the checkout with blender --background --python blender/build_thirtythree.py."""
import math
from math import pi, sin, cos
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1
bpy.context.preferences.filepaths.save_version = 0
rng = np.random.default_rng(33)


def finish(name, color, metal=0, rough=.45, glow=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    rgba = tuple((v / 255)**2.2 for v in bytes.fromhex(color)) + (1,)
    mat.diffuse_color = rgba
    shader.inputs['Base Color'].default_value = rgba
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if glow:
        shader.inputs['Emission Color'].default_value = rgba
        shader.inputs['Emission Strength'].default_value = glow
    return mat


def bake(mat, data, normal=False):
    h, w = data.shape[:2]
    img = bpy.data.images.new(mat.name, width=w, height=h, alpha=False, is_data=normal)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(data, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    tree = mat.node_tree
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.location = (-650, 320)
    tex.image = img
    out = tex.outputs[0]
    if normal:
        n = tree.nodes.new('ShaderNodeNormalMap')
        n.location = (-330, 320)
        tree.links.new(out, n.inputs[1])
        out = n.outputs[0]
    tree.links.new(out, tree.nodes['Principled BSDF'].inputs['Normal' if normal else 'Base Color'])


wood = finish('oiled_walnut', '965538', 0, .36)
deck = finish('satin_aluminium', 'c9c4bb', .68, .4)
vinyl = finish('pressed_vinyl', '121115', .16, .29)
# Bake directionally stretched, warped grain with pores and fine saw marks.
y, x = np.mgrid[0:768, 0:1536]
def noise(nx, ny):
    a = rng.normal(size=(ny+1, nx+1))
    i, j = x * nx / x.shape[1], y * ny / y.shape[0]
    ix, iy = i.astype(int), j.astype(int)
    fx, fy = i-ix, j-iy
    return ((1-fy)*((1-fx)*a[iy, ix] + fx*a[iy, ix+1])
            + fy*((1-fx)*a[iy+1, ix] + fx*a[iy+1, ix+1]))

t = y + 16*np.sin(x*.005+y*.017) + 6*noise(5, 8) + 1.7*noise(18, 27)
grain = .12*noise(4, 38) + .075*noise(16, 224) + .055*noise(150, 576)
grain += .076*np.sin(.48*t)+.048*np.sin(t*1.27)+.04*rng.normal(size=x.shape)
grain -= .20*np.maximum(0, np.cos(t*.28))**9
bake(wood, np.array([.452, .254, .131])*np.clip(1+grain*.88, .21, 1.8)[:, :, None])
bake(deck, np.array([.62, .60, .56])*(1+.057*noise(8, 760)+.029*noise(110, 755))[:, :, None])
y, x = np.mgrid[-512:512, -512:512]
r = np.maximum(1, np.hypot(x, y))
slope = .051*np.sin(r*2.71) + .025*np.sin(r*.9)
bake(vinyl, np.stack([.5+x/r*slope, .5+y/r*slope, 1-slope**2], axis=-1), True)

rubber = finish('soft_black', '171614', .04, .66)
black = finish('enamel', '212122', .48, .32)
shadow = finish('recess', '090909', 0, .95)
chrome = finish('polished_steel', 'eaeaf0', .98, .15)
metal = finish('turned_aluminium', 'cdcdca', .84, .285)
grey = finish('graphite', '464549', .78, .31)
brass = finish('brass', 'ce9657', .78, .34)
orange = finish('burnt_orange', 'f45117', .1, .35)
bulb = finish('amber_lens', 'ff5108', .05, .24, 6)
ivory = finish('ivory', 'f3e9ca')
paper = finish('jacket', 'cfbda0', 0, .74)
cover = finish('artwork', 'fafafa', 0, .68)
label = finish('paper_label', 'eb5523', 0, .64)
parts = {}


# Build in millimetres. Every point is baked in the local frame of its hinge.
class Part:
    def __init__(self, name, pivot=(0, 0, 0)):
        global current
        self.name = name
        self.origin = Vector(pivot)
        self.bm = bmesh.new()
        self.materials = []
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        parts[name] = current = self

    def add(self, vertices, faces, mat, radius=0, smooth=False, uv=None):
        mesh = bmesh.new()
        v = [mesh.verts.new(p) for p in vertices]
        for f in faces:
            mesh.faces.new([v[i] for i in f])
        if radius:
            bmesh.ops.bevel(mesh, geom=list(mesh.edges), offset=radius,
                            segments=3, affect='EDGES', profile=.5)
        mesh.normal_update()
        if mat not in self.materials:
            self.materials.append(mat)
        index = self.materials.index(mat)
        mesh.verts.index_update()
        points = [self.bm.verts.new((v.co-self.origin)*.001) for v in mesh.verts]
        for f in mesh.faces:
            face = self.bm.faces.new([points[p.index] for p in f.verts])
            face.material_index = index
            face.smooth = smooth and abs(f.normal.z) < .999
            axis = max(range(3), key=lambda k: abs(f.normal[k]))
            for loop, p in zip(face.loops, f.verts):
                x, y, z = p.co
                if uv:
                    coord = uv(x, y, z)
                elif mat == deck:
                    coord = (.5+x/500, .5+y/395)
                else:
                    coord = (.5+(y if axis == 0 else x)/530, .5+(y if axis == 2 else z)/255)
                loop[self.uv].uv = coord
        mesh.free()

    def link(self):
        me = bpy.data.meshes.new(self.name.lower())
        self.bm.to_mesh(me)
        self.bm.free()
        for mat in self.materials:
            me.materials.append(mat)
        me.update()
        assert not me.validate(), self.name
        ob = bpy.data.objects.new(self.name, me)
        scene.collection.objects.link(ob)
        ob.location = self.origin * .001


def box(mat, x, y, z, w, d, h, bevel=0, yaw=0, tilt=0):
    rot = Matrix.Rotation(yaw, 3, 'Z') @ Matrix.Rotation(tilt, 3, 'X')
    verts = [rot @ Vector((a*w/2, b*d/2, c*h/2))+Vector((x, y, z))
             for c in (-1, 1) for a, b in ((-1,-1),(1,-1),(1,1),(-1,1))]
    current.add(verts, [(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)], mat, bevel)


def lathe(mat, x, y, z, profile, count=48, axis='Z', uv=None):
    pts, faces = [], []
    for k, (radius, level) in enumerate(profile):
        for i in range(count):
            a = 2*pi*i/count
            u, v = radius*cos(a), radius*sin(a)
            pts.append((x+u, y+v, z+level) if axis == 'Z' else (x+u, y+level, z-v))
            if k:
                n, m = (k-1)*count+i, (k-1)*count+(i+1)%count
                faces.append((n, m, m+count, n+count))
    faces.extend([list(reversed(range(count))), list(range(len(pts)-count, len(pts)))])
    current.add(pts, faces, mat, smooth=True, uv=uv)


def cyl(mat, x, y, z, r, h, b=0, count=48, axis='Z'):
    profile = [(r,-h/2),(r,h/2)] if not b else [(r-b,-h/2),(r,-h/2+b),(r,h/2-b),(r-b,h/2)]
    lathe(mat, x, y, z, profile, count, axis)


def pipe(mat, path, radius, sides=12):
    points, faces = [], []
    path = list(map(Vector, path))
    for i, p in enumerate(path):
        tangent = (path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
        u = tangent.cross(Vector((0,0,1))).normalized()
        v = tangent.cross(u)
        for j in range(sides):
            a = j*2*pi/sides
            points.append(p+radius*(u*cos(a)+v*sin(a)))
            if i:
                a, b = (i-1)*sides+j, (i-1)*sides+(j+1)%sides
                faces.append((a,b,b+sides,a+sides))
    current.add(points, faces, mat, smooth=True)


def screw(x, y, z, r=2.5):
    cyl(grey, x, y, z, r, .75, .26, 16)
    box(shadow, x, y, z+.41, r*1.48, .68, .1, yaw=x*.1)


Part('Turntable_Plinth')
for x in (-201,201):
    for y in (-152,152):
        cyl(rubber, x, y, 10, 23, 19, 2, 32)
        cyl(grey, x, y, 15, 23.3, 3, 0, 32)
box(black, 0, 0, 20, 484, 368, 10, 3)
box(wood, 0, 0, 47, 500, 390, 52, 4.2)
box(shadow, 0, 0, 72, 475, 365, 4, 1.7)
box(deck, 0, 0, 74, 470, 360, 3, 1.35)
for x in (-227,227):
    for y in (-172,172):
        screw(x, y, 75.6)
box(black, 0, -195, 46, 95, 1.4, 20, .6)
box(brass, 0, -195.85, 46, 92, .8, 17, .35)
font = bpy.data.curves.new('engraving', 'FONT')
font.body = 'THIRTYTHREE'
font.align_x = font.align_y = 'CENTER'
font.size = .010
font.space_character = 1.28
font.resolution_u = 3
badge = bpy.data.objects.new('badge_engraving', font)
scene.collection.objects.link(badge)
badge.data.materials.append(black)
badge.location = (0,-.19635,.046)
badge.rotation_euler.x = pi/2
bpy.context.view_layer.objects.active = badge
badge.select_set(True)
bpy.ops.object.convert(target='MESH')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
badge.select_set(False)

X, Y = -58, 12
cyl(shadow, X, Y, 76, 163, 3, 1, 144)
cyl(grey, X, Y, 78, 161, 3, 0, 144)
cyl(chrome, X, Y, 103, 3.6, 22, .9, 32)
Part('Platter', (X,Y,89))
lathe(metal, X,Y,0, [(156,79),(159,80),(159,82.6),(157,94),(156,96),(153,97)], 160)
cyl(black,X,Y,88.5,159.08,10.86,0,160)
for z in (83,94):
    cyl(chrome,X,Y,z,159.5,1.1,0,160)
for k in range(180):
    a = k*2*pi/180
    for row in range(3):
        b = a+row*.006
        box(metal, X+159*cos(b), Y+159*sin(b), 85+row*3.45, 1.5, 2.9 if row!=1 else 4.3, 1.65, yaw=b)
cyl(rubber,X,Y,98,154,3,.6,160)
Part('Vinyl_Disc', (X,Y,100.5))
lathe(vinyl,X,Y,0,[(151,99.6),(152.32,100),(152.4,101.3),(151.8,101.65),(149,101.5)],192,
      uv=lambda x,y,z:(.5+(x-X)/305,.5+(y-Y)/305))
Part('Vinyl_Label',(X,Y,101.76))
points = [(X+50*cos(i*pi/64),Y+50*sin(i*pi/64),101.76) for i in range(128)]
current.add(points,[range(128)],label,uv=lambda x,y,z:(.5+(x-X)/100,.5+(y-Y)/100))

# Motor switch, strobe lens, speed keys and pitch scale.
current = parts['Turntable_Plinth']
cyl(black,-207,-111,79,15,7,1)
cyl(metal,-207,-111,83,14,2,.4)
box(black,-192,-102,82,16,14,12,2)
Part('Strobe_Lamp',(-187,-102,87))
box(bulb,-187,-102,87,5,11,4,1.2)
Part('Switch_Power',(-207,-111,84))
cyl(black,-207,-111,89,12,11,.8)
cyl(metal,-207,-111,94,10.7,1.8,.4)
box(shadow,-207,-104,95,1.8,6,.35)
for index, x in enumerate((-205,-157,-124)):
    w, d = (36,29) if not index else (30,17)
    current = parts['Turntable_Plinth']
    box(black,x,-155,76.4,w+3,d+3,3,1.2)
    Part(['Button_Start','Button_33','Button_45'][index],(x,-155,78))
    box(metal,x,-155,79.5,w,d,5,1.4)
    if index:
        box(bulb if index==1 else shadow,x-9,-155,82.1,3,3,.4)
current = parts['Turntable_Plinth']
box(grey,207,8,75.9,12,150,1,.4)
box(shadow,207,8,76.5,6,146,1,.45)
Part('Fader_Pitch',(207,8,81))
box(black,207,8,81,27,14,10,1.25)
box(metal,207,8,86,26,12,2,.8)
box(shadow,207,8,87.2,26,1.7,.5)
for x,name in ((145,'Warmth'), (202,'Volume')):
    current = parts['Turntable_Plinth']
    cyl(black,x,-138,77.5,20,4,.65,64)
    Part('Knob_'+name,(x,-138,79))
    cyl(grey,x,-138,87,17,17,1.1,64)
    for i in range(56):
        a = i*pi/28
        box(metal,x+16.94*cos(a),-138+16.94*sin(a),87,.8,.86,14,yaw=a)
    cyl(chrome,x,-138,95.5,17,1.3,.36,64)
    cyl(metal,x,-138,96.3,16,.65,.2,64)
    box(black,x,-126,96.72,1.7,8,.3)

# Effective length 224 mm. Stylus at (-16, -223, -29) relative to gimbal.
A, B = 128, 112
Part('Tonearm_Base')
for mat,r,h,z in [(shadow,49,3,77),(metal,47,5,80),(black,44,9,85),
                  (grey,38,6,91),(chrome,34,2,95),(black,31,7,99),
                  (metal,25,6,105),(black,19,16,114)]:
    cyl(mat,A,B,z,r,h,1 if h>2 else .42,64)
for i in range(3):
    a = (i+.5)*pi*2/3
    screw(A+39*cos(a),B+39*sin(a),90)
for x in (108,148):
    box(grey,x,B,121,8,21,37,3)
    cyl(chrome,x,B,139,5,4,.7,24)
cyl(black,174,129,82,14,12,1)
cyl(metal,174,129,89,12,4,.8)
box(black,174,136,91.25,1.2,7,.5)
cyl(black,141,-38,82,10,12,1)
cyl(chrome,141,-38,105,4,36,.6)
box(black,141,-38,124,19,8,6,1.4)
box(black,149,-38,131,4,8,14,1.5)
cyl(black,161,59,85,10,20,1)
Part('Lever_Cue',(161,59,97))
cyl(metal,161,59,97,7,11,.8)
pipe(chrome,[(161,59,98),(167,49,108),(172,35,111)],2.4)
box(black,172,34,111,9,21,8,2.2,yaw=.3)
Part('Tonearm_Pivot',(A,B,130.5))
cyl(black,A,B,130.5,16,24,2)
cyl(chrome,A,B,143,14,3,.6)
cyl(metal,A,B,145,11,2,.6)
screw(A,B,146.2,4)
cyl(chrome,A,138.9,130.5,6,43,0,32,'Y')
for mat,y,r,h in [(black,147,17,9),(chrome,153,18,4),(metal,165,18,21),(black,176,16,4)]:
    cyl(mat,A,y,130.5,r,h,.8,48,'Y')
for y in range(157,175,3):
    cyl(grey,A,y,130.5,18.1,.7,0,48,'Y')
cyl(chrome,A,92,130.5,8,17,1,40,'Y')
path = []
for i in range(61):
    t = i/60
    offset = 16*(.5-.5*cos(pi*t)) - 21*max(0,(t-.58)/.42)**2
    path.append((A+offset,90-t*177,130.5))
pipe(chrome,path,5,20)
for x,y,r in [(124,-85,7.5),(121,-91,7)]:
    cyl(grey,x,y,130.5,r,9,.6,32,'Y')
box(black,114,-105,130,20,36,7,1.5,yaw=-.42)
box(grey,125,-107,132.35,26,4,3,.7,yaw=.08)
box(black,112,-111,120,16,23,14,1,yaw=-.42)
box(orange,110,-115,113,15,15,7,1,yaw=-.42)
for x,y in [(108,-106),(119,-111)]:
    screw(x,y,133.7,2)
pipe(metal,[(110,-115,110),(112,-111,101.5)],.85,8)

# Slatted crate and tilted LP jackets. Front is a separate material/UV island.
CX = -461
Part('Record_Crate')
box(wood,CX,65,14,366,248,26,3)
for x in (CX-164, CX+164):
    for y in (-33,163):
        box(wood,x,y,102,28,26,188,2)
for i in range(3):
    for y in (-55,185):
        box(wood,CX,y,46+i*61,366,14,52,2)
        for x in (CX-165,CX+165):
            cyl(brass,x,y-7.3,46+i*61,3.2,1,.3,16,'Y')
    for x in (CX-181,CX+181):
        box(wood,x,65,46+i*61,14,226,52,2)
box(black,CX,-63,165,111,3,38,1)
box(brass,CX,-65,165,108,2,35,.7)
box(ivory,CX,-66.2,165,91,.8,23)

def sleeve(name, x, y, z, angle):
    Part(name, (x,y,z))
    box(paper,x,y,z,311,5,311,.75,tilt=-angle)
    v = [(x+u, y+sin(angle)*w-2.65*cos(angle), z+cos(angle)*w+2.65*sin(angle))
         for u,w in ((-155,-155),(155,-155),(155,155),(-155,155))]
    current.add(v,[(0,1,2,3)],cover,uv=lambda a,b,c: (.5+(a-x)/310,.5+(c-z-2.65*sin(angle))/(310*cos(angle))))

for i in range(6):
    sleeve('Crate_Sleeve_'+str(i),CX,-18+32*i,181,.11+i*.023)
Part('Active_Sleeve_Stand')
box(wood,-70,296,14,245,90,28,4)
box(black,-70,269,29,235,10,16,1)
box(black,-70,323,102,165,10,170,2,tilt=-.23)
sleeve('NowPlaying_Sleeve',-70,315,180,.21)

for part in parts.values():
    part.link()
bpy.context.view_layer.update()
tris = sum(len(o.data.loop_triangles) for o in scene.objects)
print(f'{tris:,} triangles', flush=True)
assert 30000 <= tris <= 60000
out = ROOT/'public/models/thirtythree.glb'
out.parent.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'blender/thirtythree_scene.blend'), compress=True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_yup=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                          export_draco_position_quantization=16, export_draco_texcoord_quantization=14,
                          export_draco_normal_quantization=12, export_animations=False)
print(out, out.stat().st_size, 'bytes')
