import * as T from 'three'

const {abs,cos,sin,min,max,floor,sqrt,exp,hypot,PI}=Math
const clamp=x=>min(1,max(0,x))
const smooth=x=>clamp(x)**2*(3-2*clamp(x))
const start=-56, span=82, halfStrip=3.55

// Keep the original waterline and roll the sandy shelf into asymmetric pools.
export function channelDepth(x,z,d) {
  if(d>=-.38)return 0
  const shoal=.16*sin(.92*z+.58*x)+.09*cos(2.14*x-1.17*z)+.024*sin(5.7*x+4.5*z)
  return smooth((-d-.38)/1.47)*(.51+shoal)
}

function texture(data,w,h,repeat=false) {
  const tex=new T.DataTexture(data,w,h)
  if(repeat)tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.magFilter=T.LinearFilter
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true
  tex.needsUpdate=true
  return tex
}

// Tileable noise and a warped cellular light field. Bake once, then advect
// several frequencies in the shaders without a Voronoi loop per fragment.
function rippleMap(random) {
  const n=512,rgba=new Uint8Array(n*n*4)
  function lattice(size) {
    const data=Float32Array.from({length:size*size},()=>random())
    return (i,j)=>data[((j+size)%size)*size+(i+size)%size]
  }
  function noise(size) {
    const at=lattice(size)
    return (u,v)=>{
      const x=u*size,y=v*size,i=floor(x),j=floor(y),fx=smooth(x-i),fy=smooth(y-j)
      return (at(i,j)*(1-fx)+at(i+1,j)*fx)*(1-fy)+(at(i,j+1)*(1-fx)+at(i+1,j+1)*fx)*fy
    }
  }
  const a=noise(8),b=noise(16),c=noise(32),d=noise(64),e=noise(128)
  const X=lattice(12),Y=lattice(12)
  for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k+=4){
    const u=i/n,v=j/n
    const f=b(u,v),g=b(v,u),fine=c(u,v)
    const x=u*12+.58*(f-.5)+.21*(fine-.5)
    const y=v*12+.58*(g-.5)+.21*(c(v,u)-.5)
    let first=10,second=10
    for(let r=floor(y)-1;r<=floor(y)+1;r++)for(let s=floor(x)-1;s<=floor(x)+1;s++){
      const dist=(s+.12+.76*X(s,r)-x)**2+(r+.12+.76*Y(s,r)-y)**2
      if(dist<first){second=first;first=dist}
      else if(dist<second)second=dist
    }
    const edge=sqrt(second)-sqrt(first)
    rgba[k]=255*(.57*a(u,v)+.26*f+.12*fine+.05*d(u,v))
    rgba[k+1]=255*(.61*g+.25*c(v,u)+.14*e(v,u))
    rgba[k+2]=255*(.76*exp(-edge*edge*160)+.24*exp(-edge*edge*12))
    rgba[k+3]=255*(.46*fine+.27*d(u,v)+.17*e(u,v)+.1*random())
  }
  return texture(rgba,n,n,true)
}

// River-relative coordinates keep a centimetre-scale contact field affordable
// along every bend. Red is distance to a waterline cut, green is wake energy.
function contactMap(river,meshes,obstacles) {
  const w=384,h=4096,dx=2*halfStrip/w,dz=span/h
  const field=new Uint8Array(w*h*4)
  const left=Float64Array.from({length:h},(_,j)=>river(start+(j+.5)*dz)-halfStrip)
  function stamp(x,z,rx,rz,paint) {
    const j1=max(0,floor((z-rz-start)/dz)),j2=min(h-1,floor((z+rz-start)/dz))
    for(let j=j1;j<=j2;j++){
      const i1=max(0,floor((x-rx-left[j])/dx)),i2=min(w-1,floor((x+rx-left[j])/dx))
      for(let i=i1;i<=i2;i++)paint((j*w+i)*4,left[j]+(i+.5)*dx-x,start+(j+.5)*dz-z)
    }
  }
  // Intersect the actual facets, including the square bridge piles, with y=0.
  function segment(x,z,X,Z) {
    const a=X-x,b=Z-z,l2=max(a*a+b*b,1e-8)
    stamp(x+a*.5,z+b*.5,abs(a)*.5+.32,abs(b)*.5+.32,(k,u,v)=>{
      const t=clamp((a*u+b*v)/l2+.5)-.5
      const dist=sqrt((u-t*a)**2+(v-t*b)**2)
      field[k]=max(field[k],255*(1-dist/.32))
    })
  }
  for(const mesh of meshes){
    const p=mesh.geometry.attributes.position.array
    for(let i=0;i<p.length;i+=9){
      let x,z
      for(let j=0;j<9;j+=3){
        const a=i+j,b=i+(j+3)%9
        if((p[a+1]<0)===(p[b+1]<0))continue
        const t=p[a+1]/(p[a+1]-p[b+1])
        const X=p[a]+(p[b]-p[a])*t,Z=p[a+2]+(p[b+2]-p[a+2])*t
        if(x!==undefined)segment(x,z,X,Z)
        x=X;z=Z
      }
    }
  }
  for(const [x,z,r] of obstacles) {
    const slope=(river(z+.05)-river(z-.05))*10
    const sz=1/hypot(1,slope),sx=slope*sz
    const length=.62+2.35*r
    stamp(x+sx*length*.5,z+sz*length*.5,r+length*.68,r+length*.68,(k,u,v)=>{
      const along=(u*sx+v*sz)/length
      if(along<0||along>1)return
      const across=abs(u*sz-v*sx)
      const width=.045+.16*r+.075*along
      const a=(across-r*.86-along*length*.22)/width
      const b=(across-r*.7-along*length*.09)/width
      field[k+1]=max(field[k+1],255*(1-along*along)*min(1,exp(-a*a)+.5*exp(-b*b)))
    })
  }
  return texture(field,w,h)
}

// Low, lichen-streaked outcrops, with a few broken-off satellites. These are
// real occluders and shadow casters, unlike the fine submerged gravel below.
function outcrops(scene,river,width,h,obstacles,random,stoneRegistry) {
  const p=[],colors=[],stone=new T.IcosahedronGeometry(1,1)
  const points=stone.attributes.position,pt=new T.Vector3()
  const palette=[0x73685b,0x77736c,0x696564,0x898372,0x958a7b]
  function rock(x,z,r,tall) {
    const angle=random()*PI,co=cos(angle),si=sin(angle)
    const base=h(x,z)-min(.08,r*.59),phase=6*random()
    const color=new T.Color(palette[floor(random()*palette.length)])
    for(let i=0;i<points.count;i+=3){
      let top=0
      for(let j=0;j<3;j++){
        pt.fromBufferAttribute(points,i+j)
        const size=r*(.94+.12*sin(pt.x*4+pt.y*2+pt.z*3+phase))
        const u=pt.x*size,v=pt.z*size*.74
        const y=base+(tall-base)*min(1,(pt.y+1)*.53+.08*pt.x-.046*pt.z)
        p.push(x+co*u-si*v,y,z+si*u+co*v)
        top+=y/3
      }
      const tint=color.clone().multiplyScalar(.81+random()*.32)
      if(r>.14&&top>tall*.68&&random()<.36)tint.lerp(new T.Color(0x99a342),.56)
      for(let j=0;j<3;j++)colors.push(tint.r,tint.g,tint.b)
    }
    if(base<0&&tall>0)obstacles.push([x,z,.8*r])
    if(stoneRegistry){
      stoneRegistry.add({
        x,z,rx:r*1.04,rz:r*.78,angle,yBase:base,yTop:tall,
        climbable:r>=.16,repelWeight:r>=.14?1:.65
      })
    }
  }
  for(const [z,side,r] of [[-29,.1,.5],[-25,-.56,.36],[-18,.51,.46],[-11,-.45,.53],
    [-7,.57,.41],[-3,-.34,.4],[.14,.49,.37],[1.05,-.57,.3],
    [5.48,.49,.42],[6.65,-.44,.34],[9.58,.45,.3],[13,-.38,.46],[16,.4,.55],[21,-.3,.44]]) {
    const x=river(z)+side*width(z)
    rock(x,z,r,.62*r)
    rock(x-Math.sign(side)*r*.93,z+r*.48,.47*r,.23*r)
    rock(x+Math.sign(side)*r*.68,z-r*.89,.38*r,.15*r)
  }
  // Small gravel bars break up the bare soil between the larger bank stones.
  for(let i=0;i<170;i++){
    const z=-34+random()*56,side=random()<.5?-1:1
    for(let j=0;j<5;j++){
      const Z=z+(random()-.5)*.68
      const X=river(Z)+side*(width(Z)-.11+random()*.33)
      const size=.023+.102*random()**2
      rock(X,Z,size,h(X,Z)+size*.62)
    }
  }
  stone.dispose()
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  const mesh=new T.Mesh(g,new T.MeshLambertMaterial({vertexColors:true}))
  mesh.receiveShadow=mesh.castShadow=true
  scene.add(mesh)
  return mesh
}

function pebbles(scene,river,width,h,random) {
  const g=new T.IcosahedronGeometry(1,0)
  const count=8700
  const mesh=new T.InstancedMesh(g,new T.MeshLambertMaterial(),count)
  const m=new T.Object3D(),color=new T.Color()
  const palette=[0x827b71,0xc4ae8c,0xf1d69f,0x8e7154,0x524e46,0xb99c75,0x6c7776]
  let n=0
  for(let i=0;i<count;i++){
    const z=-37+random()*61
    const x=river(z)+(2*random()-1)*(width(z)-.23)
    const y=h(x,z)
    const size=.025+.137*random()**2.8
    if(y>-.05||size*.66>-y-.018)continue
    if(random()>.73+.26*sin(3*x+2*z+1.1*sin(3*z)))continue
    m.position.set(x,y+.045*size,z)
    m.rotation.set(.24*random(),PI*random(),.22*random())
    m.scale.set(size,size*(.32+.29*random()),size*(.52+.48*random()))
    m.updateMatrix()
    mesh.setMatrixAt(n,m.matrix)
    mesh.setColorAt(n++,color.setHex(palette[floor(random()*palette.length)]))
  }
  mesh.count=n
  mesh.castShadow=mesh.receiveShadow=true
  scene.add(mesh)
  return mesh
}

// Refract submerged vertices towards the viewer using apparent depth (Snell's
// law at a flat interface). Keep the physical coordinates for the shadow map,
// gravel and moving caustics. Surface-crossing props retain their exact cut.
function underwater(mesh,uniforms,kind) {
  const mat=mesh.material
  mat.customProgramCacheKey=()=>'stream-bed-'+kind
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms)
    const header=`
      uniform sampler2D ripple;
      uniform float uTime;
      varying vec3 vBed;
    `
    shader.vertexShader=header+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      vec4 bedPoint=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        bedPoint=instanceMatrix*bedPoint;
      #endif
      vBed=bedPoint.xyz;
      ${kind==='solid'?'':`
      if(vBed.y<0.){
        vec3 toEye=normalize(cameraPosition-vBed);
        float cosine=max(toEye.y,0.);
        float apparent=.75*cosine*inversesqrt(.4375+.5625*cosine*cosine);
        vec2 wave=texture2D(ripple,vBed.xz*.31-vec2(0.,uTime*.06)).rg-.5;
        bedPoint.y*=apparent;
        bedPoint.xz-=wave*vBed.y*.086;
        gl_Position=projectionMatrix*modelViewMatrix*bedPoint;
      }`}
    `)
    shader.fragmentShader=header+shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(vBed.y<.36){
        vec2 uv=vBed.xz;
        vec4 grains=texture2D(ripple,uv*.93);
        ${kind==='sand'?`
        float gravel=texture2D(ripple,uv*vec2(1.68,2.4)).g;
        outgoingLight*=1.+(gravel*.44+grains.a*.8-.62)*(1.-smoothstep(.15,.36,vBed.y));`:''}
        float wet=1.-smoothstep(.012,.11,vBed.y+.061*(grains.a-.5));
        outgoingLight*=mix(vec3(1.),vec3(.54,.61,.62),wet);
        if(vBed.y<.006){
          float depth=max(-vBed.y,0.);
          float light=clamp(reflectedLight.directDiffuse.g/max(diffuseColor.g,.002),0.,1.);
          ${kind==='sand'?`
          float grit=texture2D(ripple,uv*2.3).a;
          vec3 sand=mix(vec3(.34,.24,.155),vec3(.84,.69,.41),grains.r);
          sand*=.43+.53*grit+.27*grains.a+.22*smoothstep(.55,.63,grains.g);
          sand*=.36+light;
          outgoingLight=mix(outgoingLight,sand,smoothstep(0.,.16,depth));`:''}
          vec2 q=uv*.195+vec2(.018,-.034)*uTime;
          vec4 a=texture2D(ripple,q);
          vec4 b=texture2D(ripple,mat2(.87,.5,-.5,.87)*uv*.255-vec2(.017,.025)*uTime);
          float net=texture2D(ripple,q+.062*(b.rg-.5)).b;
          float caustic=(net*(.27+.96*b.r)+.44*b.b*a.g)*smoothstep(.02,.25,depth);
          vec3 filterColor=exp(-depth*vec3(3.2,.85,.5));
          outgoingLight=outgoingLight*filterColor+vec3(.006,.165,.162)*(1.-filterColor)*(.6+light);
          outgoingLight+=vec3(.3,.58,.43)*caustic*(.06+light)*(.32+grains.r);
        }
      }
      #include <opaque_fragment>
    `)
  }
}

const shared=`
  uniform float uTime,uWind,uGustEnv,uWakeTime;
  uniform vec2 uWindDir,uOffsetA,uOffsetB,uActorWaterDir;
  uniform vec4 uActorWater;
  uniform vec4 uLegL,uLegR,uLegFlowL,uLegFlowR,uBodyWake,uBodyFlow,uStaffWater;
  uniform vec4 uWakeTrail[14];
  uniform vec4 uWavePackets[10];
  uniform sampler2D ripple,contacts;
  varying vec3 vWater,vChannel;
  varying float vWind;

  // C2-continuous compact window vanishing in value & slope at u = 1
  float c2Win(float u) {
    float t = clamp(1.0 - u, 0.0, 1.0);
    return t * t * (1.0 + 2.0 * clamp(u, 0.0, 1.0));
  }

  // Potential-flow 2D dipole streamline deflection + leeward entrainment around a submerged cylinder:
  // Bends the stream's flow texture coordinates so ripples, chop & bubbles visibly part around the legs!
  vec2 cylinderFlowDeflect(vec2 p, vec4 cyl, vec4 cylFlow) {
    if (cyl.z <= 0.01) return vec2(0.0);
    vec2 rel = p - cyl.xy;
    float rSq = dot(rel, rel);
    float maxR = cyl.w * 7.5;
    if (rSq >= maxR * maxR) return vec2(0.0);
    float r = sqrt(rSq);
    float win = c2Win(r / maxR);
    vec2 inDir = cylFlow.xy; // +inDir = downstream relative flow direction
    vec2 perp = vec2(-inDir.y, inDir.x);
    float s = dot(rel, inDir);
    float n = dot(rel, perp);
    float R2 = cyl.w * cyl.w * 1.45;
    // Lateral streamline parting around flanks + slight downstream drag entrainment in lee cavity
    float lateralPart = (R2 * n) / (rSq + R2 * 0.85) * 1.35;
    float wakeDrag = -exp(-n * n / (R2 * 1.8)) * smoothstep(-cyl.w * 0.4, cyl.w * 2.2, s) * cyl.w * 0.42;
    return (perp * lateralPart + inDir * wakeDrag) * win * clamp(cyl.z / 0.28, 0.25, 1.0);
  }

  // Open-channel surface-piercing bluff cylinder hydrodynamics:
  //   out.x     = free-surface elevation delta (bow run-up > 0, flank Bernoulli draw-down < 0, lee depression < 0)
  //   out.yz    = analytical surface slope (dx, dz)
  //   out.w     = separated shear-layer wake turbulence energy (analogous to rock contact.g!)
  //   contactD  = signed distance to upstream/flank attached meniscus (analogous to rock dist for native lace!)
  //   cavityOut = leeward dead-water recirculation pocket [0..1]
  vec4 evalOpenChannelCylinder(
    vec2 p,
    vec4 cyl,
    vec4 cylFlow,
    vec2 turbWarp,
    inout float contactD,
    inout float cavityOut
  ) {
    if (cyl.z <= 0.01) return vec4(0.0);
    vec2 rawRel = p - cyl.xy;
    float rawR = length(rawRel);
    float R = max(0.045, cyl.w);
    float maxReach = R * 9.5 + 0.35;
    if (rawR >= maxReach) return vec4(0.0);

    vec2 inDir = cylFlow.xy; // +inDir = downstream relative flow; -inDir = upstream stagnation face!
    vec2 perp = vec2(-inDir.y, inDir.x);

    // Coordinates in flow-aligned cylinder frame (warped subtly by creek turbulence)
    vec2 rel = rawRel + turbWarp * 0.048;
    float r = max(0.015, length(rel));
    float s = dot(rel, inDir);   // s < 0 upstream stagnation, s > 0 downstream wake
    float n = dot(rel, perp);
    float absN = abs(n);
    float win = c2Win(rawR / maxReach);

    float sub = clamp(cyl.z / 0.38, 0.2, 1.1);
    float relSpd = cylFlow.z;
    float frD = clamp(cylFlow.w, 0.1, 2.2);
    float dynHead = clamp(0.28 + 0.52 * frD, 0.28, 1.35) * sub;

    // 1) Attached Waterline Meniscus Distance (upstream stagnation nose & flanks up to +-108 deg separation!)
    float cosUpstream = clamp(-s / r, -1.0, 1.0); // +1 at upstream nose, 0 at 90-deg flanks, -1 in lee
    float attachMask = smoothstep(-0.34, 0.28, cosUpstream);
    if (attachMask > 0.02) {
      float surfDist = max(0.0, rawR - R * 0.92);
      // Inflate effective distance on the separated lee side so crisp attached lace peels off cleanly at flanks
      float effDist = mix(0.45, surfDist, attachMask);
      contactD = min(contactD, effDist);
    }

    // 2) Upstream Stagnation Bow Run-Up & Horseshoe Vortex Wrap Crest (s < 0 -> kinetic to potential head)
    float upAngle = max(0.0, cosUpstream);
    float bowDist = (r - R * 1.05) / (R * 1.35);
    float bowRunup = exp(-bowDist * bowDist * 1.8) * pow(upAngle, 1.35) * dynHead * 0.020;

    // Detached horseshoe roller arc wrapping from upstream nose around flanks
    float shoeCurve = length(vec2(max(0.0, -s + R * 0.25) * 1.15, absN * 0.88)) - R * 1.85;
    float shoeEnv = exp(-(shoeCurve * shoeCurve) / (R * R * 1.9)) * smoothstep(-R * 1.4, R * 0.4, -s) * dynHead;
    float shoeOsc = cos(shoeCurve * 26.0 - uWakeTime * 5.2);
    float hShoe = shoeEnv * 0.0065 * shoeOsc;

    // 3) Bernoulli Flank Acceleration Draw-Down (at +-85 deg shoulders, flow accelerates ~2x -> surface drops!)
    float sinFlank = 1.0 - cosUpstream * cosUpstream; // peaks at 1.0 on left/right shoulders
    float flankRadial = exp(-pow((r - R * 1.28) / (R * 1.1), 2.0));
    float hFlank = -flankRadial * sinFlank * dynHead * 0.011;

    // 4) Leeward Recirculation Cavity (low-pressure dead-water dimple directly behind cylinder, s > 0, |n| < 0.72 R)
    float leeAlong = smoothstep(0.0, R * 0.55, s) * (1.0 - smoothstep(R * 1.4, R * 4.8, s));
    float leeCore = exp(-(n * n) / (R * R * 0.62)) * leeAlong * sub;
    cavityOut = max(cavityOut, leeCore * clamp(0.5 + 0.45 * frD, 0.4, 1.0));
    float hCavity = -leeCore * dynHead * 0.011;

    // 5) Twin Separated Shear Layers peeling off +-R*0.86 shoulders (matching native rock wake geometry!)
    float wakeLen = min(1.55, 0.28 + R * (2.5 + 2.35 * clamp(relSpd / 1.8, 0.18, 1.25)));
    float uWake = s / max(0.18, wakeLen);
    float shearEnergy = 0.0;
    float hShear = 0.0;
    vec2 sShear = vec2(0.0);
    if (uWake > -0.14 && uWake < 1.0) {
      float alongEnv = smoothstep(-0.14, 0.10, uWake) * (1.0 - uWake * uWake);
      float shearHalfW = 0.038 + R * 0.26 + 0.068 * max(0.0, uWake);
      float trackOuter = R * 0.88 + max(0.0, uWake) * wakeLen * 0.22;
      float trackInner = R * 0.70 + max(0.0, uWake) * wakeLen * 0.09;
      float a = (absN - trackOuter) / shearHalfW;
      float b = (absN - trackInner) / shearHalfW;
      float ribbon = min(1.0, exp(-a * a) + 0.5 * exp(-b * b));
      shearEnergy = alongEnv * ribbon * clamp(0.42 + 0.58 * (relSpd / 1.65), 0.36, 1.05) * sub;

      // Subtle diverging Kelvin wavelet ripple along the separated shear layers
      float ripPhase = a * 2.5 - s * 13.5 + uWakeTime * 6.4;
      hShear = shearEnergy * 0.006 * cos(ripPhase);
      sShear = (perp * sign(n) * (-2.4) + inDir * 4.6) * (shearEnergy * 0.015 * sin(ripPhase));
    }

    float hTotal = (bowRunup + hShoe + hFlank + hCavity + hShear) * win;
    vec2 rDir = rel / r;
    vec2 slopeLocal =
      rDir * (-(bowRunup * 3.2 + hFlank * 2.6 + hCavity * 2.0) / max(R, 0.07)) +
      rDir * (-shoeEnv * 0.14 * sin(shoeCurve * 26.0 - uWakeTime * 5.2)) +
      sShear;

    return vec4(hTotal, slopeLocal * win, shearEnergy * win);
  }

  // Evaluate full open-channel obstacle field: twin legs + staff ferrule + Lagrangian wake trail + step rings
  vec4 evalCharacterWake(
    vec2 p,
    float depthMask,
    vec2 turbWarp,
    out float charContactDist,
    out float leeCavity
  ) {
    charContactDist = 99.0;
    leeCavity = 0.0;

    vec4 wL = evalOpenChannelCylinder(p, uLegL, uLegFlowL, turbWarp, charContactDist, leeCavity);
    vec4 wR = evalOpenChannelCylinder(p, uLegR, uLegFlowR, turbWarp, charContactDist, leeCavity);

    // Surface-skimming floating skirt/cape bluff envelope when wading deeper than hem level (>0.26m)
    vec4 wB = vec4(0.0);
    float bodyCavity = 0.0;
    if (uBodyWake.z > 0.01) {
      wB = evalOpenChannelCylinder(p, uBodyWake, uBodyFlow, turbWarp, charContactDist, bodyCavity) * 0.88;
      leeCavity = max(leeCavity, bodyCavity);
    }

    // Optional miniature obstacle wake where the lantern staff ferrule dips into shallow creek water
    vec4 wS = vec4(0.0);
    if (uStaffWater.z > 0.01) {
      vec4 staffCyl = vec4(uStaffWater.xy, uStaffWater.z, 0.034);
      vec4 staffFlow = vec4(uLegFlowL.xy, uStaffWater.w, clamp(uStaffWater.w / 0.56, 0.2, 1.8));
      wS = evalOpenChannelCylinder(p, staffCyl, staffFlow, turbWarp, charContactDist, leeCavity) * 0.68;
    }

    float hSum = wL.x + wR.x + wB.x + wS.x;
    vec2 slopeSum = wL.yz + wR.yz + wB.yz + wS.yz;
    // Combine overlapping shear-layer energies smoothly & shelter the interior dead-water recirculation pocket!
    float legShear = max(wL.w, wR.w) + 0.25 * min(wL.w, wR.w);
    float shearTurb = max(max(legShear * (1.0 - 0.72 * bodyCavity), wB.w), wS.w);

    // Curved river-advected Lagrangian wake vorticity parcels shed from separated outer shoulders
    float trailTurb = 0.0;
    for (int i = 0; i < 14; i++) {
      vec4 nd = uWakeTrail[i];
      if (nd.w > 0.008) {
        vec2 rel = (p + turbWarp * 0.075) - nd.xy;
        float r = length(rel);
        float maxR = nd.z * 2.3;
        if (r < maxR) {
          float w = c2Win(r / maxR);
          // Hollowed vortex-ring shear rim: clear calm core, lacy turbulence at r ~ 0.80 * nd.z
          float rim = exp(-pow((r - nd.z * 0.80) / (nd.z * 0.44), 2.0));
          float e = nd.w * w * (0.08 + 0.92 * rim);
          trailTurb = max(trailTurb, e);
          float eddyOsc = sin(r * 18.0 - uWakeTime * 5.4 + float(i) * 1.7);
          hSum += e * 0.0035 * eddyOsc;
          slopeSum += (rel / max(r, 0.03)) * (e * 0.055 * cos(r * 18.0 - uWakeTime * 5.4 + float(i) * 1.7));
        }
      }
    }

    // Discrete dispersive footstep & jump-splash gravity-capillary rings
    float splashFoam = 0.0;
    for (int i = 0; i < 10; i++) {
      vec4 pkt = uWavePackets[i];
      float age = uWakeTime - pkt.z;
      const float maxAge = 1.85;
      if (pkt.w > 0.01 && age >= 0.0 && age < maxAge) {
        vec2 rel = (p + turbWarp * (0.035 + 0.045 * age)) - pkt.xy;
        float r = length(rel);
        float front = 0.10 + age * 1.14;
        float width = 0.14 + age * 0.13;
        float diff = (r - front) / width;
        if (abs(diff) < 2.2) {
          float lifeFade = 1.0 - age / maxAge;
          lifeFade *= lifeFade;
          float radialWin = 1.0 - smoothstep(1.3, 2.2, abs(diff));
          float env = exp(-diff * diff * 1.15) * lifeFade * radialWin * pkt.w;
          float kDisp = mix(24.0, 15.0, smoothstep(-1.2, 1.2, diff));
          float phase = (r - front) * kDisp - age * 2.0;
          float wCos = cos(phase);
          float wSin = sin(phase);
          hSum += env * 0.012 * wCos;
          vec2 rDir = rel / max(r, 0.032);
          slopeSum += rDir * (-env * 0.13 * wSin);
          float earlySplash = (1.0 - smoothstep(0.04, 0.28, age)) * (1.0 - smoothstep(0.16, 0.38, r));
          splashFoam += env * earlySplash * 0.48 * max(0.0, wCos);
        }
      }
    }

    float wakeEnergy = clamp(
      max(shearTurb, trailTurb * 0.76 * (1.0 - 0.65 * leeCavity)) + splashFoam,
      0.0,
      0.88
    );
    leeCavity *= depthMask;
    return vec4(hSum * depthMask, slopeSum * depthMask, wakeEnergy * depthMask);
  }
`
const vertexShader=shared+`
  #include <common>
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  attribute vec3 channel;
  void main(){
    vChannel=channel;
    vec2 p=position.xz;
    vec2 q=texture2D(ripple,p*.021-uOffsetB*.09).rg;
    float gust=texture2D(ripple,p*.009-uOffsetA*.11+q*.067).r;
    vWind=uWind*(.17+.83*uGustEnv*smoothstep(.28,.78,gust));
    float along=channel.x*.98+p.y*4.3-uTime*2.7;
    float crossWind=dot(p,uWindDir)*9.-uTime*5.1+q.g*5.;
    float rise=.009*sin(along)+.004*cos(p.y*8.5-channel.x*2.8-uTime*3.3)
              +vWind*.007*sin(crossWind);
    float depthMask=smoothstep(0.,.20,channel.y);
    float dummyDist,dummyCav;
    vec4 wake=evalCharacterWake(p,depthMask,q-.5,dummyDist,dummyCav);
    vWater=position;
    vWater.y=rise*depthMask+wake.x;
    vec4 worldPosition=vec4(vWater,1.);
    vec4 mvPosition=viewMatrix*worldPosition;
    gl_Position=projectionMatrix*mvPosition;
    vec3 transformedNormal=normalMatrix*normal;
    #include <shadowmap_vertex>
    #include <fog_vertex>
  }
`

const fragmentShader=shared+`
  #include <common>
  #include <fog_pars_fragment>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>

  void main(){
    vec2 p=vWater.xz;
    vec3 eye=normalize(cameraPosition-vWater);
    float sun=getShadowMask();
    float depth=max(vChannel.y+vWater.y,0.);
    float nearBank=vChannel.z;
    vec2 fieldUV=vec2(vChannel.x/${(2*halfStrip).toFixed(3)}+.5,(p.y-(${start.toFixed(1)}))/${span.toFixed(1)});
    vec2 contact=texture2D(contacts,fieldUV).rg;

    // Along-stream and cross-wind layers move independently, deflected around submerged legs & floating hem by dipole streamlines!
    vec2 flowDeflect=
      cylinderFlowDeflect(p,uLegL,uLegFlowL)+
      cylinderFlowDeflect(p,uLegR,uLegFlowR)+
      cylinderFlowDeflect(p,uBodyWake,uBodyFlow)*.75;
    vec2 flow=vec2(vChannel.x+flowDeflect.x,p.y+flowDeflect.y-uTime*.56);
    vec4 swell=texture2D(ripple,flow*vec2(.116,.172));
    vec4 chop=texture2D(ripple,flow*vec2(.185,.425)+.093*swell.rg+vec2(.017,.048)*uTime);
    vec2 breeze=vec2(dot(p,uWindDir),dot(p,uWindDir.yx*vec2(-1.,1.)));
    vec4 gust=texture2D(ripple,breeze*vec2(.47,.125)-uOffsetB*.19+.04*chop.rg);
    float charContactDist,leeCavity;
    vec4 charWake=evalCharacterWake(
      p,smoothstep(0.,.18,vChannel.y),(swell.rg-.5)+.6*(chop.rg-.5),
      charContactDist,leeCavity
    );
    float totWakeTurb=max(contact.g,charWake.w*.82);
    vec2 ambientSlopes=(swell.rg-.5)*vec2(.205,.245)+(chop.gr-.5)*vec2(.08,.22)
               +(gust.rg-.5)*(.04+.22*vWind);
    // Calm the ambient high-frequency chop inside the sheltered leeward recirculation cavity,
    // while adding turbulent eddy chop along the separated shear layers!
    vec2 slopes=ambientSlopes*(1.-.42*leeCavity)+totWakeTurb*(chop.ga-.5)*.37
               -charWake.yz*1.12;
    vec3 N=normalize(vec3(slopes.x,1.,slopes.y));
    vec3 R=reflect(-eye,N);
    float fresnel=pow(1.-clamp(dot(eye,N),0.,1.),3.4);

    // Stylised horizon: broken bands of sky, ochre foliage and the timber
    // span. Projecting the reflected ray onto the deck keeps it view dependent.
    vec2 echo=p+R.xz*2.85/max(.34,R.y);
    vec4 canopy=texture2D(ripple,echo*.074);
    float branches=smoothstep(.42,.59,canopy.r*.68+canopy.g*.32);
    vec3 sky=mix(vec3(.92,.88,.68),vec3(.34,.72,1.),smoothstep(0.,.76,R.y));
    vec3 autumn=mix(vec3(.092,.132,.088),vec3(1.,.49,.086),(.22+.77*canopy.a)*branches);
    vec3 reflection=mix(sky,autumn,(1.-smoothstep(.21,.86,R.y))*(.52+.47*branches));
    vec2 arch=p+R.xz*1.23/max(.13,R.y);
    float deckDist=abs(arch.y-3.4+2.1*sin((arch.x+7.)*.24));
    float underBridge=(1.-smoothstep(.95,1.32,deckDist))*(1.-smoothstep(3.8,4.3,abs(arch.x+7.)));
    reflection=mix(reflection,vec3(.087,.055,.039),underBridge*.84);

    float pool=smoothstep(.16,1.05,depth+.115*(swell.r-.5));
    vec3 water=mix(vec3(.061,.64,.51),vec3(.005,.177,.254),pool);
    water*=mix(vec3(.32,.45,.56),vec3(1.),sun)*(.92+.18*swell.g+.08*chop.r)*(1.-.10*leeCavity);
    float coverage=mix(.12,.76,smoothstep(0.,.97,depth));
    float shine=(.045+.87*fresnel+.15*underBridge+.064*smoothstep(.61,.8,swell.r))*(.74+.26*sun);
    float alpha=coverage+shine*(1.-coverage);
    vec3 color=mix(water,reflection,shine/max(alpha,.001));

    // Bright broken waterlines (including upstream/flank attached meniscus on submerged legs!) and separated wakes.
    float rock=(1.-contact.r)*.32;
    float dist=min(min(nearBank,rock),charContactDist);
    vec4 eddies=texture2D(ripple,flow*vec2(.79,.67)+swell.gr*.06);
    float rough=chop.g*.45+eddies.r*.55;
    float ridge=dist+.076*(rough-.5)+.061*(eddies.a-.5);
    float aa=max(.006,.56*fwidth(ridge));
    float lace=(1.-smoothstep(.009-aa,.022+aa,abs(ridge-.021)))*(.32+.68*smoothstep(.33,.57,rough));
    float second=(1.-smoothstep(.005,.013+aa,abs(ridge-.104-.038*sin(8.*p.y-uTime*3.+swell.r*6.))))*smoothstep(.48,.67,rough);
    float bubble=texture2D(ripple,flow*vec2(1.37,.85)).g;
    float wake=contact.g*smoothstep(.31,.62,chop.g*.26+eddies.g*.47+bubble*.27);
    // Separated shear-layer & advected eddy foam uses the exact same Voronoi cellular lace (eddies.b) as native rock wakes!
    float charTurbMask=smoothstep(.34,.66,chop.g*.27+eddies.g*.46+bubble*.27);
    float charFoam=charWake.w*charTurbMask*(.76+.95*eddies.b)*.84;
    float foam=max(lace,second*.74)+wake*(.96+1.12*eddies.b)+charFoam;
    foam+=smoothstep(.58,.76,bubble*.56+eddies.a*.44)*(1.-smoothstep(.04,.23,dist)+max(contact.g,charWake.w*.62))*.81;
    foam=clamp(foam,0.,1.);
    color=mix(color,vec3(.9,1.,.91)*(.52+.48*sun),foam);
    alpha=mix(alpha,1.,foam);

    // Thin interrupted crests and view-dependent pinpricks of sunlight.
    vec4 streak=texture2D(ripple,vec2(p.x*.17,(p.y-uTime*.37)*.84)+swell.rg*.12);
    float crest=streak.g*.63+chop.r*.23+swell.a*.14;
    float glint=smoothstep(.662-.026*vWind,.795,crest);
    float flash=smoothstep(.73,.82,streak.r*.47+streak.a*.53+.03*vWind);
    float facet=texture2D(ripple,p*vec2(.28,1.25)+swell.rg*.15-vec2(.01,.31)*uTime).g;
    float flecks=smoothstep(.739,.787,facet*.75+chop.g*.25+.027*vWind);
    float spec=pow(max(0.,dot(R,normalize(vec3(-37.,38.,5.)))),105.);
    float sparkle=(glint*.94+flash+flecks+spec*(.31+1.7*streak.r))*sun;
    color+=vec3(1.08,1.04,.81)*sparkle+vec3(.28,.42,.38)*smoothstep(.62,.75,crest)*(.23+.32*sun);
    alpha=mix(alpha,1.,min(1.,sparkle));
    gl_FragColor=vec4(color,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

export function createStream({scene,ground,scenery,river,width,h,obstacles,windUniforms,litter,stoneRegistry,waterUniforms}) {
  let seed=24715
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const rocks=outcrops(scene,river,width,h,obstacles,random,stoneRegistry)
  const gravel=pebbles(scene,river,width,h,random)
  const defaultWake={
    uWakeTime:{value:0},
    uActorWater:{value:new T.Vector4(999,999,0,0)},
    uActorWaterDir:{value:new T.Vector2(0,1)},
    uLegL:{value:new T.Vector4(999,999,0,0.095)},
    uLegR:{value:new T.Vector4(999,999,0,0.095)},
    uLegFlowL:{value:new T.Vector4(0,1,0.56,0.52)},
    uLegFlowR:{value:new T.Vector4(0,1,0.56,0.52)},
    uBodyWake:{value:new T.Vector4(999,999,0,0)},
    uBodyFlow:{value:new T.Vector4(0,1,0.56,0.35)},
    uStaffWater:{value:new T.Vector4(999,999,0,0)},
    uWakeTrail:{value:Array.from({length:14},()=>new T.Vector4(999,999,0.15,0))},
    uWavePackets:{value:Array.from({length:10},()=>new T.Vector4(0,0,-99,0))},
  }
  const uniforms={
    ...windUniforms,
    ...(waterUniforms||defaultWake),
    ripple:{value:rippleMap(random)},
    contacts:{value:contactMap(river,[scenery,rocks],obstacles)}
  }
  ground.material=ground.material.clone()
  scenery.material=scenery.material.clone()
  underwater(ground,uniforms,'sand')
  underwater(gravel,uniforms,'gravel')
  underwater(rocks,uniforms,'solid')
  underwater(scenery,uniforms,'solid')

  // Stencil masks for terrain-only silhouette: solid terrain & outcrops write 1; submerged gravel writes 0
  for (const [m, ref] of [[ground.material, 1], [rocks.material, 1], [gravel.material, 0], [scenery.material, 0]]) {
    m.stencilWrite = true
    m.stencilRef = ref
    m.stencilFunc = T.AlwaysStencilFunc
    m.stencilZPass = T.ReplaceStencilOp
  }

  const g=new T.PlaneGeometry(2,span,54,820)
  g.rotateX(-PI/2)
  g.translate(0,0,start+span/2)
  const pos=g.attributes.position,channel=[]
  for(let i=0;i<pos.count;i++){
    const z=pos.getZ(i),dx=pos.getX(i)*(width(z)+.08),x=river(z)+dx
    pos.setX(i,x)
    channel.push(dx,-h(x,z),width(z)-.15-abs(dx))
  }
  g.setAttribute('channel',new T.Float32BufferAttribute(channel,3))
  const material=new T.ShaderMaterial({
    vertexShader,fragmentShader,lights:true,fog:true,
    uniforms:{...T.UniformsUtils.merge([T.UniformsLib.lights,T.UniformsLib.fog]),...uniforms},
    transparent:true,depthWrite:true,
    stencilWrite:true,stencilRef:0,stencilFunc:T.AlwaysStencilFunc,stencilZPass:T.ReplaceStencilOp
  })
  const stream=new T.Mesh(g,material)
  // Opaque cutout foliage and submerged geometry have already filled depth.
  // Write the surface before the white wind ribbons enter the transparent pass.
  stream.renderOrder=-1
  stream.receiveShadow=true
  scene.add(stream)
  return driftLeaves(scene,litter,river,width,obstacles,windUniforms,random,uniforms.uActorWater)
}

// Surface tracers borrow the same curled maple blade as the forest floor.
// A fixed streamline per leaf avoids accumulating timestep error at bends.
function driftLeaves(scene,litter,river,width,obstacles,wind,random,actorWaterUniform) {
  const leaves=Array.from({length:54},(_,i)=>({
    z:start+span*(i+random())/54,side:(random()-.5)*1.41,
    phase:random()*2*PI,speed:.39+.17*random(),scale:.52+.34*random(),
    pushedX:0,
  }))
  const leafMat=new T.MeshLambertMaterial({
    side:T.DoubleSide,
    stencilWrite:true,stencilRef:0,stencilFunc:T.AlwaysStencilFunc,stencilZPass:T.ReplaceStencilOp
  })
  const mesh=new T.InstancedMesh(litter,leafMat,leaves.length)
  const m=new T.Object3D(),hues=[0xffc32a,0xf47915,0xe43508,0xffa20c]
  for(let i=0;i<leaves.length;i++)mesh.setColorAt(i,new T.Color(hues[i%hues.length]))
  mesh.frustumCulled=false
  mesh.receiveShadow=true
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  const bars=obstacles.map(([x,z,r])=>({x,z,r,mid:river(z),radius:width(z)-.32}))
  return ()=>{
    const t=wind.uTime.value
    const aw=actorWaterUniform?.value
    const actorInWater=aw&&aw.z>0.015
    leaves.forEach((lf,i)=>{
      let {z,side,phase,speed,scale}=lf
      z=start+(z-start+t*speed)%span
      const mid=river(z)
      let dx=side*(width(z)-.32)+.091*sin(phase+t*1.3)
      for(const bar of bars){
        if(abs(z-bar.z)>bar.r+.83)continue
        const {x:ox,z:oz,r}=bar
        const d=ox-mid,sep=side*bar.radius+bar.mid-ox
        if(abs(sep)>r+.46)continue
        const edge=d+(sep<0?-1:1)*(r+.17)
        dx+=(edge-dx)*smooth((r+.83-abs(z-oz))/.72)
      }
      // Part floating maple leaves around the wading character & swirl gently behind
      if(actorInWater){
        const dz=z-aw.y
        if(dz>-0.75&&dz<1.65){
          const worldX=mid+dx
          const sep=worldX-aw.x
          const clearR=0.46+min(0.26,aw.w*0.07)
          if(abs(sep)<clearR+0.35){
            const sign=sep===0?(i%2?1:-1):(sep>0?1:-1)
            const targetEdge=(aw.x-mid)+sign*(clearR+0.12)
            const env=smooth((0.75+dz)/0.55)*(1-smooth((dz-0.35)/1.3))
            lf.pushedX+=(targetEdge-dx-lf.pushedX)*0.22*env
          }
        }
      }
      lf.pushedX*=0.94
      dx+=lf.pushedX
      const limit=width(z)-.37
      dx=max(-limit,min(dx,limit))
      const y=.009*sin(dx*.98+z*4.3-t*2.7)+.004*cos(z*8.5-dx*2.8-t*3.3)
      m.position.set(mid+dx,.012+y+.009*wind.uWind.value,z)
      m.rotation.set(.03*sin(phase+t),phase+t*.39+.33*cos(phase+t)+lf.pushedX*.45,.03)
      m.scale.setScalar(scale)
      m.updateMatrix()
      mesh.setMatrixAt(i,m.matrix)
    })
    mesh.instanceMatrix.needsUpdate=true
  }
}
