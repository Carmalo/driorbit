export const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);
  vec3 p1=vec3(a0.zw,h.y);
  vec3 p2=vec3(a1.xy,h.z);
  vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p){float f=0.0,a=0.5;for(int i=0;i<6;i++){f+=a*snoise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=0.5;}return f;}
vec3 sphereDir(vec2 uv){
  float lon=(uv.x-0.5)*6.2831853;
  float lat=(uv.y-0.5)*3.1415926;
  return vec3(cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon));
}
`;

export const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}
`;

// r: height, g: land mask, b: city lights, a: neon network
export const BAKE_PLANET = /* glsl */ `
${NOISE}
uniform vec3 sites[5];
varying vec2 vUv;
void main(){
  vec3 p=sphereDir(vUv);
  vec3 q=vec3(fbm(p*1.2+vec3(4.0)),fbm(p*1.2+vec3(9.1,1.0,2.0)),fbm(p*1.2+vec3(2.0,7.0,5.0)));
  float h=fbm(p*1.6+q*0.9);
  float nearSite=0.0;
  for(int i=0;i<5;i++){
    float d=distance(p,sites[i]);
    h+=smoothstep(0.42,0.0,d)*0.32;
    nearSite=max(nearSite,smoothstep(0.2,0.0,d));
  }
  h-=0.03;
  float land=smoothstep(0.0,0.025,h);
  float detail=fbm(p*10.0)*0.5+0.5;
  float height=clamp(0.45+h*0.9+detail*0.12*land,0.0,1.0);

  float r1=1.0-smoothstep(0.0,0.016,abs(snoise(p*5.0+vec3(7.0))));
  float r2=1.0-smoothstep(0.0,0.012,abs(snoise(p*12.0+vec3(2.0,5.0,1.0))));
  float coast=1.0-smoothstep(0.0,0.012,abs(h));
  float net=clamp(r1*0.95+r2*0.45*land+coast*0.35,0.0,1.0)*smoothstep(-0.02,0.02,h);

  float dens=smoothstep(-0.15,0.4,fbm(p*3.5+vec3(5.0)))*land;
  float sp=snoise(p*95.0)*0.5+0.5;
  float sp2=snoise(p*38.0+vec3(3.0))*0.5+0.5;
  float city=dens*(smoothstep(0.6,0.86,sp)*0.9+smoothstep(0.55,0.9,sp2)*0.45);
  city+=net*land*0.35;
  city+=nearSite*(0.35+0.65*sp)*land;
  gl_FragColor=vec4(height,land,clamp(city,0.0,1.0),net);
}
`;

export const BAKE_CLOUDS = /* glsl */ `
${NOISE}
varying vec2 vUv;
void main(){
  vec3 p=sphereDir(vUv);
  vec3 q=vec3(fbm(p*1.6),fbm(p*1.6+vec3(5.2,1.3,2.8)),fbm(p*1.6+vec3(1.7,9.2,4.4)));
  float c=fbm(p*vec3(3.2,6.0,3.2)+q*1.4);
  float a=smoothstep(0.08,0.55,c);
  a*=0.55+0.45*smoothstep(-0.3,0.5,fbm(p*9.0));
  gl_FragColor=vec4(a,0.0,0.0,1.0);
}
`;

export const BAKE_NEBULA = /* glsl */ `
${NOISE}
varying vec2 vUv;
void main(){
  vec3 p=sphereDir(vUv);
  float n1=fbm(p*1.4+vec3(2.0));
  float n2=fbm(p*2.8+vec3(8.0,1.0,3.0));
  float band=exp(-pow(dot(p,normalize(vec3(0.3,1.0,0.2)))*2.2,2.0));
  vec3 col=vec3(0.16,0.06,0.26)*smoothstep(-0.05,0.7,n1)*(0.4+band);
  col+=vec3(0.02,0.16,0.22)*smoothstep(0.0,0.8,n2)*(0.3+band);
  col+=vec3(0.03,0.035,0.06)*band;
  gl_FragColor=vec4(col*0.55,1.0);
}
`;

export const PLANET_VERT = /* glsl */ `
varying vec3 vObj;
varying vec3 vViewPos;
void main(){
  vObj=position;
  vec4 mv=modelViewMatrix*vec4(position,1.0);
  vViewPos=mv.xyz;
  gl_Position=projectionMatrix*mv;
}
`;

export const PLANET_FRAG = /* glsl */ `
uniform sampler2D map;
uniform vec3 sunObj;
uniform vec3 camObj;
uniform float time;
uniform float lightsBoost;
varying vec3 vObj;

float hexEdge(vec2 p){
  vec2 r=vec2(1.0,1.7320508);
  vec2 h=r*0.5;
  vec2 a=mod(p,r)-h;
  vec2 b=mod(p-h,r)-h;
  vec2 g=dot(a,a)<dot(b,b)?a:b;
  vec2 q=abs(g);
  return 0.5-max(q.x*0.5+q.y*0.8660254,q.x);
}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}

void main(){
  vec3 p=normalize(vObj);
  float lat=asin(clamp(p.y,-1.0,1.0));
  float lon=atan(p.x,p.z);
  vec2 uv=vec2(lon/6.2831853+0.5,lat/3.1415926+0.5);
  vec4 t=texture2D(map,uv);
  float land=t.g, city=t.b, net=t.a;

  float ex=1.0/2048.0, ey=1.0/1024.0;
  float dE=(texture2D(map,uv+vec2(ex,0.0)).r-texture2D(map,uv-vec2(ex,0.0)).r)/(2.0*ex*6.2831853*max(cos(lat),0.05));
  float dN=(texture2D(map,uv+vec2(0.0,ey)).r-texture2D(map,uv-vec2(0.0,ey)).r)/(2.0*ey*3.1415926);
  vec3 east=normalize(vec3(cos(lon),0.0,-sin(lon)));
  vec3 north=normalize(cross(p,east));
  north*=sign(dot(north,vec3(0.0,1.0,0.0))+1e-4);
  vec3 n=normalize(p-(dE*east+dN*north)*0.012*(0.25+land));

  vec3 L=normalize(sunObj);
  vec3 V=normalize(camObj-vObj);
  float ndl=dot(n,L);
  float geo=dot(p,L);
  float day=smoothstep(-0.12,0.22,geo);
  float diff=clamp(ndl,0.0,1.0);

  // metallic plating on land
  vec2 cell=floor(uv*vec2(512.0,256.0));
  float plate=hash(cell);
  vec2 f=fract(uv*vec2(512.0,256.0));
  float seam=smoothstep(0.0,0.06,min(min(f.x,1.0-f.x),min(f.y,1.0-f.y)));
  vec3 landCol=mix(vec3(0.075,0.08,0.09),vec3(0.19,0.2,0.215),t.r*1.2-0.35);
  landCol*=0.82+0.3*plate;
  landCol*=0.75+0.25*seam;
  landCol=mix(landCol,vec3(0.11,0.14,0.15),smoothstep(0.75,0.95,t.r)*0.5);
  vec3 seaCol=vec3(0.006,0.018,0.04)+vec3(0.0,0.02,0.035)*smoothstep(0.3,0.45,t.r);
  vec3 albedo=mix(seaCol,landCol,land);

  vec3 sun=vec3(1.0,0.96,0.9)*2.4;
  vec3 col=albedo*sun*diff;

  // sea specular
  vec3 R=reflect(-L,n);
  float spec=pow(max(dot(R,V),0.0),70.0)*(1.0-land);
  col+=vec3(1.0,0.92,0.8)*spec*2.2*day;
  float specL=pow(max(dot(R,V),0.0),12.0)*land*0.12;
  col+=sun*specL*day;

  // hex energy grid over the ocean
  float hx=hexEdge(vec2(uv.x*220.0,uv.y*110.0));
  float hexLine=(1.0-smoothstep(0.0,0.045,hx))*(1.0-land)*smoothstep(0.1,0.5,cos(lat));
  float scan=exp(-pow((p.y-sin(time*0.22))*7.0,2.0));
  col+=vec3(0.15,0.75,1.0)*hexLine*(0.025+0.5*scan);

  // night: city lights and neon network
  float night=1.0-day*0.88;
  float flick=0.85+0.15*sin(time*3.0+city*40.0);
  col+=vec3(1.0,0.62,0.28)*pow(city,1.4)*3.2*night*flick*lightsBoost;
  float pulse=0.5+0.5*sin(time*1.6-lon*6.0+lat*4.0);
  col+=vec3(0.2,0.85,1.0)*net*(0.35+1.4*pulse)*(0.35+0.65*night)*lightsBoost;

  // atmospheric haze at the limb
  float fres=pow(1.0-max(dot(p,V),0.0),2.6);
  col+=mix(vec3(0.02,0.05,0.12),vec3(0.25,0.5,1.0),day)*fres*0.55;
  // terminator glow
  col+=vec3(1.0,0.45,0.2)*exp(-pow(geo*7.0,2.0))*0.05;

  gl_FragColor=vec4(col,1.0);
}
`;

export const CLOUD_FRAG = /* glsl */ `
uniform sampler2D map;
uniform vec3 sunObj;
varying vec3 vObj;
void main(){
  vec3 p=normalize(vObj);
  vec2 uv=vec2(atan(p.x,p.z)/6.2831853+0.5,asin(clamp(p.y,-1.0,1.0))/3.1415926+0.5);
  float a=texture2D(map,uv).r;
  float lit=smoothstep(-0.18,0.35,dot(p,normalize(sunObj)));
  vec3 c=vec3(0.92,0.95,1.0)*(0.03+lit*1.25);
  c+=vec3(1.0,0.5,0.25)*exp(-pow(dot(p,normalize(sunObj))*6.0,2.0))*0.25;
  gl_FragColor=vec4(c,a*0.62);
}
`;

export const ATMO_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vWN;
void main(){
  vN=normalize(normalMatrix*normal);
  vWN=normalize(mat3(modelMatrix)*normal);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}
`;

export const ATMO_FRAG = /* glsl */ `
uniform vec3 sunDir;
varying vec3 vN;
varying vec3 vWN;
void main(){
  float d=-dot(vN,vec3(0.0,0.0,1.0));
  float i=pow(clamp(d/0.47,0.0,1.0),3.0);
  float s=smoothstep(-0.45,0.6,dot(vWN,normalize(sunDir)));
  vec3 c=mix(vec3(0.15,0.35,0.9),vec3(0.35,0.75,1.0),s);
  gl_FragColor=vec4(c*i*mix(0.2,1.3,s),1.0);
}
`;

export const RING_VERT = /* glsl */ `
varying float vR;
varying vec3 vW;
void main(){
  vR=length(position.xy);
  vec4 w=modelMatrix*vec4(position,1.0);
  vW=w.xyz;
  gl_Position=projectionMatrix*viewMatrix*w;
}
`;

export const RING_FRAG = /* glsl */ `
uniform vec3 sunDir;
uniform float inner;
uniform float outer;
uniform float time;
varying float vR;
varying vec3 vW;
void main(){
  float t=(vR-inner)/(outer-inner);
  float b=0.5+0.5*sin(t*63.0);
  float b2=0.5+0.5*sin(t*171.0+1.3);
  float b3=0.5+0.5*sin(t*23.0+0.4);
  float dens=mix(0.25,1.0,b*b2)*mix(0.5,1.0,b3);
  dens*=smoothstep(0.02,0.05,abs(t-0.63));
  dens*=smoothstep(0.0,0.06,t)*smoothstep(1.0,0.82,t);
  vec3 L=normalize(sunDir);
  float along=dot(vW,L);
  vec3 perp=vW-along*L;
  float shadow=(along<0.0&&length(perp)<1.0)?0.12:1.0;
  vec3 c=mix(vec3(0.55,0.78,0.95),vec3(0.95,0.83,0.68),t)*0.75*shadow;
  float glow=exp(-pow((t-0.35)*40.0,2.0))*(0.6+0.4*sin(time*2.0));
  c+=vec3(0.2,0.9,1.0)*glow*1.5;
  gl_FragColor=vec4(c,dens*0.26+glow*0.2);
}
`;

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir=normalize(position);
  vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  gl_Position=p.xyww;
}
`;

export const SKY_FRAG = /* glsl */ `
uniform sampler2D map;
varying vec3 vDir;
void main(){
  vec3 p=normalize(vDir);
  vec2 uv=vec2(atan(p.x,p.z)/6.2831853+0.5,asin(clamp(p.y,-1.0,1.0))/3.1415926+0.5);
  gl_FragColor=vec4(texture2D(map,uv).rgb,1.0);
}
`;

export const STAR_VERT = /* glsl */ `
attribute float size;
attribute float seed;
attribute vec3 tint;
uniform float time;
uniform float pr;
varying vec3 vTint;
varying float vA;
void main(){
  vTint=tint;
  vA=0.65+0.35*sin(time*(0.6+seed*2.0)+seed*40.0);
  vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  gl_Position=p.xyww;
  gl_PointSize=size*pr;
}
`;

export const STAR_FRAG = /* glsl */ `
varying vec3 vTint;
varying float vA;
void main(){
  float d=length(gl_PointCoord-0.5);
  float a=smoothstep(0.5,0.0,d);
  gl_FragColor=vec4(vTint*a*a*vA*1.6,1.0);
}
`;

export const TRAFFIC_VERT = /* glsl */ `
attribute vec4 orbit; // radius, inclination, node, phase
attribute float speed;
attribute vec3 tint;
uniform float time;
uniform float pr;
varying vec3 vTint;
void main(){
  vTint=tint;
  float a=orbit.w+time*speed;
  vec3 p=vec3(cos(a),0.0,sin(a))*orbit.x;
  float ci=cos(orbit.y), si=sin(orbit.y);
  p=vec3(p.x,p.y*ci-p.z*si,p.y*si+p.z*ci);
  float cn=cos(orbit.z), sn=sin(orbit.z);
  p=vec3(p.x*cn+p.z*sn,p.y,-p.x*sn+p.z*cn);
  vec4 mv=modelViewMatrix*vec4(p,1.0);
  gl_Position=projectionMatrix*mv;
  gl_PointSize=pr*(5.0/-mv.z)*1.2;
}
`;

export const TRAFFIC_FRAG = /* glsl */ `
varying vec3 vTint;
void main(){
  float d=length(gl_PointCoord-0.5);
  float a=smoothstep(0.5,0.0,d);
  gl_FragColor=vec4(vTint*a*2.2,a);
}
`;

export const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
`;

export const BEAM_FRAG = /* glsl */ `
uniform vec3 color;
uniform float strength;
uniform float time;
varying vec2 vUv;
void main(){
  float a=pow(1.0-vUv.y,2.2);
  float stripes=0.7+0.3*sin(vUv.y*60.0-time*6.0);
  gl_FragColor=vec4(color*a*stripes*strength,1.0);
}
`;

export const FLAME_VERT = /* glsl */ `
varying vec2 vUv;
uniform float time;
void main(){
  vUv=uv;
  vec3 p=position;
  float w=1.0+0.08*sin(time*60.0+p.y*90.0);
  p.xz*=w;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
}
`;

export const FLAME_FRAG = /* glsl */ `
uniform float time;
uniform float power;
varying vec2 vUv;
void main(){
  float y=vUv.y; // 1 at the nozzle, 0 at the tip
  float core=pow(y,3.0);
  vec3 hot=vec3(0.8,0.9,1.0)*4.0;
  vec3 mid=vec3(1.0,0.55,0.18)*2.6;
  vec3 c=mix(mid,hot,core);
  float flick=0.8+0.2*sin(time*70.0+vUv.x*30.0);
  float a=pow(y,0.9)*flick*power;
  gl_FragColor=vec4(c*a,1.0);
}
`;

export const PARTICLE_VERT = /* glsl */ `
attribute float life;
attribute float kind;
uniform float pr;
varying float vLife;
varying float vKind;
void main(){
  vLife=life;
  vKind=kind;
  vec4 mv=modelViewMatrix*vec4(position,1.0);
  gl_Position=projectionMatrix*mv;
  float s=kind>0.5?mix(22.0,6.0,life):mix(14.0,4.0,life);
  gl_PointSize=life>0.0?pr*s*(0.12/-mv.z)*10.0:0.0;
}
`;

export const PARTICLE_FRAG = /* glsl */ `
varying float vLife;
varying float vKind;
void main(){
  float d=length(gl_PointCoord-0.5);
  float a=smoothstep(0.5,0.0,d)*vLife;
  vec3 fire=mix(vec3(1.0,0.35,0.1),vec3(1.0,0.85,0.5),vLife)*2.2;
  vec3 dust=vec3(0.55,0.6,0.68)*0.5;
  vec3 c=vKind>0.5?dust:fire;
  gl_FragColor=vec4(c*a,vKind>0.5?a*0.6:a);
}
`;
