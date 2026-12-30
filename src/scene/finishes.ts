import * as T from 'three'

export function canvas(width: number, height = width) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  return element.getContext('2d')!
}

export function canvasMap(image: HTMLCanvasElement, gltf = false) {
  const map = new T.CanvasTexture(image)
  map.colorSpace = T.SRGBColorSpace
  map.flipY = !gltf
  return map
}

// Print in deck millimetres so labels stay registered to their switches at every angle.
function printDeck() {
  const c = canvas(2350, 1800)
  c.scale(5, 5)
  c.translate(235, 180)
  const ink = '#24211f'
  c.fillStyle = c.strokeStyle = ink
  const text = (s: string, x: number, z: number, h = 4.1, weight = 600) => {
    c.font = weight + ' ' + h + 'px Arial,sans-serif'
    c.textAlign = 'center'
    c.fillText(s, x, z)
  }
  function line(x: number, z: number, u: number, v: number, w = 0.45) {
    c.lineWidth = w
    c.beginPath()
    c.moveTo(x, z)
    c.lineTo(u, v)
    c.stroke()
  }
  c.textAlign = 'left'
  c.font = 'bold italic 8px Arial'
  c.fillText('ThirtyThree', -218, -156)
  c.font = 'bold 2.55px Arial'
  c.fillText('DIRECT  DRIVE   •   STEREO  TURNTABLE', -218, -150)
  text('POWER', -207, 90)
  text('START / STOP', -205, 135)
  text('SPEED', -140, 141)
  line(-173, 139, -152, 139)
  line(-128, 139, -108, 139)
  text('PITCH ADJ.', 207, -91, 4.5)
  text('± 8%', 207, -84, 3.9)
  for (let i = -16; i <= 16; i++) {
    const z = -8 + i * 4.2
    line(196, z, 196 - (i % 4 ? 3 : 6), z, i % 4 ? 0.42 : 0.8)
    if (i % 4 === 0) text((i > 0 ? '+' : '') + i / 2, 184, z + 1.35, 4)
  }
  for (const [i, x] of [145, 202].entries()) {
    text(i ? 'VOLUME' : 'WARMTH', x, 170, 4.7, 700)
    for (let k = 0; k <= 30; k++) {
      const a = ((k - 15) * Math.PI) / 20,
        u = Math.sin(a),
        v = -Math.cos(a),
        r = k % 3 ? 23 : 25
      line(x + u * 21.6, 138 + v * 21.6, x + u * r, 138 + v * r, k % 3 ? 0.45 : 0.88)
    }
    text('0', x - 12, 159, 3.5)
    text('10', x + 12, 159, 3.5)
  }
  text('CUE', 165, -16, 4)
  text('ANTI-SKATE', 188, -151, 3.7)
  text('QUARTZ LOCK', -201, -144, 3)
  function shade(x: number, y: number, r: number, w: number) {
    const g = c.createRadialGradient(x, y, r - w, x, y, r)
    g.addColorStop(0, 'rgba(19,9,3,.83)')
    g.addColorStop(0.3, 'rgba(22,10,4,.36)')
    g.addColorStop(1, 'rgba(22,10,4,0)')
    c.fillStyle = g
    c.fillRect(x - r, y - r, r * 2, r * 2)
  }
  shade(-56, -9, 178, 20)
  shade(130, -110, 57, 12)
  shade(146, 140, 26, 9)
  shade(203, 140, 26, 9)
  shade(-206, 112, 21, 8)
  return c.canvas
}

function surface(
  parent: T.Object3D,
  image: HTMLCanvasElement,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
) {
  const m = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({
      map: canvasMap(image),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  )
  m.rotation.x = -Math.PI / 2
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

export function finishDeck(root: T.Group) {
  surface(root, printDeck(), 0.47, 0.36, 0, 0.07558, 0)
  for (const s of ['33', '45', 'Start']) {
    const c = canvas(360, 210)
    c.font = 'bold 94px Arial'
    c.fillStyle = '#161616'
    c.textAlign = 'center'
    c.fillText(s === 'Start' ? '▶ Ⅱ' : s, 180, 139)
    surface(
      root.getObjectByName('Button_' + s)!,
      c.canvas,
      0.025,
      0.014,
      s === 'Start' ? 0 : 0.003,
      0.00422,
      0,
    )
  }
  const card = canvas(720, 180)
  card.fillStyle = '#251911'
  card.font = 'bold 88px monospace'
  card.textAlign = 'center'
  card.fillText('RECORDS', 360, 122)
  surface(root, card.canvas, 0.09, 0.022, -0.461, 0.165, 0.0668).rotation.x = 0
}

// Groove highlights follow the view/light bisector, independent of the rotating label.
// Filter the fine bands by screen-space footprint to avoid moiré at grazing angles.
export function vinylFinish(material: T.MeshStandardMaterial) {
  material.normalScale.set(0.07, 0.07)
  material.metalness = 0.16
  material.roughness = 0.34
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 waxPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n waxPoint=(modelMatrix*vec4(position,1.)).xyz;',
      )
    shader.fragmentShader =
      'varying vec3 waxPoint;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec2 disk=waxPoint.xz-vec2(-.058,-.012);
      float d=length(disk);
      vec3 eye=normalize(cameraPosition-waxPoint);
      vec2 v=normalize(disk+vec2(.00001));
      vec2 bisector=normalize(eye.xz+vec2(-.74,-.12));
      float lobe=abs(dot(v,bisector));
      float side=abs(dot(v,normalize(eye.xz+vec2(.73,-.15))));
      float r=d*1000.;
      float tracks=smoothstep(59.,60.,r)*(1.-smoothstep(147.8,148.4,r));
      float gap=1.-smoothstep(.35,.97,abs(mod(r-4.,18.)-9.));
      float band=.52+.25*sin(r*2.2)+.18*sin(r*.71)+.16*sin(r*1.27);
      float grain=.5+.5*sin(r*5.)*(1.-smoothstep(.28,.68,fwidth(r)));
      float groove=(.38+grain*.29+band*.52)*(1.-.62*gap);
      vec3 refl=vec3(1.,.88,.75)*(.087*pow(lobe,8.)+.17*pow(lobe,65.))
               +vec3(.68,.75,.96)*(.042*pow(side,15.)+.08*pow(side,52.));
      outgoingLight=outgoingLight*.44+(.004+refl)*mix(.24,groove,tracks);
      outgoingLight+=vec3(.02)*(1.-smoothstep(.1,.36,abs(r-52.)));
      #include <opaque_fragment>`,
      )
  }
}

export function desk(root: T.Group, scene: T.Scene) {
  let walnut: T.Texture | null = null
  root.traverse((o) => {
    if (o instanceof T.Mesh && o.material.name === 'oiled_walnut') walnut = o.material.map
  })
  const mat = new T.MeshStandardMaterial({
    map: walnut,
    color: walnut ? 0x966858 : 0x522b1b,
    roughness: 0.58,
  })
  if (mat.map) {
    mat.map = mat.map.clone()
    mat.map.wrapS = mat.map.wrapT = T.MirroredRepeatWrapping
    mat.map.repeat.set(8, 13.33)
  }
  const desk = new T.Mesh(new T.PlaneGeometry(8, 8), mat)
  desk.rotation.x = -Math.PI / 2
  desk.receiveShadow = true
  scene.add(desk)
  // Soft contact footprints supplement the much longer directional shadows.
  const ctx = canvas(512)
  ctx.filter = 'blur(22px)'
  ctx.fillStyle = 'rgba(15,5,0,.95)'
  ctx.fillRect(45, 45, 422, 422)
  ctx.filter = 'blur(7px)'
  ctx.fillRect(53, 53, 406, 406)
  const footprints = new T.InstancedMesh(
    new T.PlaneGeometry().rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: canvasMap(ctx.canvas), transparent: true, depthWrite: false }),
    4,
  )
  const matrix = new T.Matrix4()
  function contact(i: number, x: number, z: number, w: number, d: number) {
    footprints.setMatrixAt(i, matrix.makeScale(w * 1.24, 1, d * 1.24).setPosition(x, 0.0004, z))
  }
  contact(0, 0, 0.004, 0.51, 0.4)
  contact(1, -0.461, -0.065, 0.37, 0.254)
  contact(2, -0.07, -0.296, 0.25, 0.1)
  contact(3, 0.412, -0.229, 0.22, 0.22)
  scene.add(footprints)
  // A fabric-covered bookshelf monitor and a braided lead frame the right of the deck.
  const speaker = new T.Group()
  speaker.position.set(0.412, 0.16, -0.229)
  speaker.rotation.y = -0.21
  const trim = new T.MeshStandardMaterial({
    map: walnut,
    color: walnut ? 0xe5c5a4 : 0x85472a,
    roughness: 0.39,
  })
  const cabinet = new T.InstancedMesh(new T.BoxGeometry(), trim, 5)
  cabinet.setMatrixAt(0, matrix.makeScale(0.205, 0.32, 0.205))
  for (const sign of [-1, 1]) {
    cabinet.setMatrixAt(2 + sign, matrix.makeScale(0.007, 0.32, 0.009).setPosition(sign * 0.099, 0, 0.107))
    cabinet.setMatrixAt(3 + sign, matrix.makeScale(0.191, 0.007, 0.009).setPosition(0, sign * 0.1565, 0.107))
  }
  cabinet.castShadow = true
  const grille = new T.Mesh(new T.BoxGeometry(0.189, 0.304, 0.005), wovenFabric())
  grille.position.z = 0.104
  speaker.add(cabinet, grille)
  scene.add(speaker)
  const path = new T.CatmullRomCurve3([
    new T.Vector3(0.16, 0.04, -0.19),
    new T.Vector3(0.28, 0.009, -0.14),
    new T.Vector3(0.32, 0.006, 0.055),
    new T.Vector3(0.44, 0.006, 0.1),
    new T.Vector3(0.505, 0.006, 0.19),
    new T.Vector3(0.44, 0.006, 0.31),
    new T.Vector3(0.39, 0.006, 0.51),
    new T.Vector3(0.51, 0.006, 1.46),
  ])
  const cable = new T.Mesh(
    new T.TubeGeometry(path, 96, 0.0048, 12),
    new T.MeshStandardMaterial({ color: 0x171313 }),
  )
  scene.add(cable)
}

// A single tile drives thread colour, relief and roughness. Alternate over/under every crossing.
function wovenFabric() {
  const fabric = canvas(256),
    relief = canvas(256)
  const rgb = fabric.createImageData(256, 256),
    data = relief.createImageData(256, 256)
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4
      const warp = Math.sin(((x + 0.5) * Math.PI) / 8) ** 4
      const weft = Math.sin(((y + 0.5) * Math.PI) / 8) ** 4
      const above = ((x >> 3) + (y >> 3)) % 2
      const h = above ? Math.max(warp, 0.68 * weft) : Math.max(weft, 0.68 * warp)
      const fleck = 5 * Math.sin(x * 37 + y * 93)
      rgb.data[i] = 31 + h * 105 + fleck
      rgb.data[i + 1] = 24 + h * 83 + fleck
      rgb.data[i + 2] = 18 + h * 60 + fleck
      data.data[i] = h * 255
      data.data[i + 1] = 255 - h * 60
      rgb.data[i + 3] = data.data[i + 3] = 255
    }
  fabric.putImageData(rgb, 0, 0)
  relief.putImageData(data, 0, 0)
  const map = canvasMap(fabric.canvas),
    bumpMap = new T.CanvasTexture(relief.canvas)
  for (const tile of [map, bumpMap]) {
    tile.wrapS = tile.wrapT = T.RepeatWrapping
    tile.repeat.set(3, 5)
  }
  return new T.MeshStandardMaterial({ map, bumpMap, bumpScale: 0.00024, roughnessMap: bumpMap, roughness: 1 })
}

export function strobeGlow(lamp: T.Object3D) {
  const ctx = canvas(64)
  const halo = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  halo.addColorStop(0, '#ffbc67')
  halo.addColorStop(0.2, '#ff580073')
  halo.addColorStop(1, '#ff430000')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, 64, 64)
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map: canvasMap(ctx.canvas),
      blending: T.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
    }),
  )
  sprite.position.y = 0.006
  sprite.scale.setScalar(0.046)
  lamp.add(sprite)
  return sprite
}
