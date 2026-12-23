/** GLSL for the ink simulation and the scenes drawn on top of it. */
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 v; out vec4 o;
`;
export const QUAD = `#version 300 es
in vec2 p; out vec2 v; void main(){ v=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;

/** Ink colour ramp, looped. Keep in step with \`ink()\` in palette.ts. */
export const RAMP = `
vec3 ramp(float h){
  h=fract(h)*6.; float i=floor(h), f=smoothstep(0.,1.,h-i);
  vec3 c[7]=vec3[7](vec3(1.,.29,.16),vec3(1.,.66,.16),vec3(.80,1.,.86),vec3(.16,.86,.74),vec3(.27,.60,1.),vec3(1.,.40,.60),vec3(1.,.29,.16));
  return mix(c[int(i)],c[int(i)+1],f); }
`;
export const NOISE = `
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
`;

export const SPLAT = HEAD + `uniform sampler2D t; uniform float aspect,r,cap; uniform vec2 at; uniform vec3 c;
// Water can only hold so much ink: the fuller it is, the less a new drop adds.
void main(){ vec2 d=v-at; d.x*=aspect; vec3 b=texture(t,v).xyz; float room=cap>0.?clamp(1.-dot(b,vec3(.34))/cap,0.,1.):1.; o=vec4(b+exp(-dot(d,d)/r)*c*room,1.); }`;
export const ADVECT = HEAD + `uniform sampler2D vel,t; uniform vec2 px; uniform float dt,fade;
void main(){ vec2 q=v-dt*texture(vel,v).xy*px; o=texture(t,q)/(1.+fade*dt); }`;
export const CURL = HEAD + `uniform sampler2D vel; uniform vec2 px;
void main(){ float l=texture(vel,v-vec2(px.x,0)).y,r=texture(vel,v+vec2(px.x,0)).y,b=texture(vel,v-vec2(0,px.y)).x,t=texture(vel,v+vec2(0,px.y)).x; o=vec4(.5*(r-l-t+b),0,0,1); }`;
export const VORTEX = HEAD + `uniform sampler2D vel,curl; uniform vec2 px; uniform float k,dt;
void main(){ float l=texture(curl,v-vec2(px.x,0)).x,r=texture(curl,v+vec2(px.x,0)).x,b=texture(curl,v-vec2(0,px.y)).x,t=texture(curl,v+vec2(0,px.y)).x,c=texture(curl,v).x;
  vec2 f=.5*vec2(abs(t)-abs(b),abs(r)-abs(l)); f/=length(f)+1e-4; f*=k*c; f.y*=-1.;
  o=vec4(clamp(texture(vel,v).xy+f*dt,-1500.,1500.),0,1); }`;
export const DIVERGE = HEAD + `uniform sampler2D vel; uniform vec2 px;
void main(){ vec2 L=v-vec2(px.x,0),R=v+vec2(px.x,0),B=v-vec2(0,px.y),T=v+vec2(0,px.y),c=texture(vel,v).xy;
  float l=texture(vel,L).x,r=texture(vel,R).x,b=texture(vel,B).y,t=texture(vel,T).y;
  if(L.x<0.)l=-c.x; if(R.x>1.)r=-c.x; if(T.y>1.)t=-c.y; if(B.y<0.)b=-c.y; o=vec4(.5*(r-l+t-b),0,0,1); }`;
export const PRESSURE = HEAD + `uniform sampler2D prs,dvg; uniform vec2 px;
void main(){ o=vec4((texture(prs,v-vec2(px.x,0)).x+texture(prs,v+vec2(px.x,0)).x+texture(prs,v-vec2(0,px.y)).x+texture(prs,v+vec2(0,px.y)).x-texture(dvg,v).x)*.25,0,0,1); }`;
export const PROJECT = HEAD + `uniform sampler2D prs,vel; uniform vec2 px;
void main(){ vec2 g=vec2(texture(prs,v+vec2(px.x,0)).x-texture(prs,v-vec2(px.x,0)).x,texture(prs,v+vec2(0,px.y)).x-texture(prs,v-vec2(0,px.y)).x); o=vec4(texture(vel,v).xy-g,0,1); }`;
export const COPY = HEAD + `uniform sampler2D t; uniform float k; void main(){ o=texture(t,v)*k; }`;

export const BLUR = HEAD + `uniform sampler2D t; uniform vec2 px; uniform float cut;
void main(){ vec3 s=texture(t,v).rgb*4.; for(int i=0;i<4;i++){ vec2 d=vec2(i<2?-1.:1.,(i&1)==0?-1.:1.)*px; s+=texture(t,v+d).rgb*2.+texture(t,v+vec2(d.x,0)*1.6).rgb*.5+texture(t,v+vec2(0,d.y)*1.6).rgb*.5; }
  s/=16.; float l=max(s.r,max(s.g,s.b)); o=vec4(s*smoothstep(cut,cut+.6,l+1e-4),1.); }`;

/** Final picture: water, ink with a wet surface, bloom, shockwaves, lenses and the hidden place. */
export const SCENE = HEAD + RAMP + NOISE + `
uniform sampler2D dye,bloom,vel,words; uniform float wordsOn; uniform vec2 res,px; uniform float time,deep,flash,calm; uniform vec2 heart;
uniform vec4 shock[4]; uniform vec4 lens[3];
vec3 beyond(vec2 q,float r,float a){
  // Endless light falling outwards from a quiet dark centre.
  float z=1./(r+.05), t=time*(calm>.5?.03:.22);
  float n1=noise(vec2(a*14.,z*1.4+t*3.)), n2=noise(vec2(a*46.+9.,z*.55+t*5.)), n3=noise(vec2(a*120.,z*.3+t*2.));
  // stitch the seam where the angle wraps round
  float seam=smoothstep(0.,.35,3.14159-abs(a));
  float rays=mix(.35,pow(n1,3.)*1.5+pow(n2,7.)*3.5+pow(n3,14.)*7.,seam)*smoothstep(.14,.62,r);
  float neb=fbm(q*2.2+vec2(t*.4,-t*.3)); float neb2=fbm(q*3.4-neb*1.8+t*.2);
  vec3 c=vec3(.012,.012,.022)+vec3(.05,.10,.34)*pow(neb,2.)*1.5+vec3(.36,.05,.20)*pow(neb2,4.)*2.1;
  c+=mix(vec3(.55,.75,1.),vec3(1.,.93,.86),n1)*rays*.55;
  // accretion ring, bent over the top of the hole
  float ring=exp(-pow((r-.205)*34.,2.)); float band=exp(-pow((q.y+.012*sin(a*3.+t))*26.,2.))*smoothstep(.62,.2,r)*smoothstep(.155,.2,r);
  float swirl=.65+.35*noise(vec2(a*6.-t*7.,r*30.));
  c+=(vec3(1.,.96,.90)*ring*1.5+vec3(.62,.80,1.)*band*1.35)*swirl;
  c+=vec3(.42,.55,1.)*exp(-pow((r-.21)*9.,2.))*.24;
  float hole=smoothstep(.178,.192,r)+band*.9; c*=clamp(hole,0.,1.);
  vec2 g=floor(q*90.); float st=hash(g); vec2 f=fract(q*90.)-.5; c+=vec3(.8,.9,1.)*step(.985,st)*smoothstep(.32,0.,length(f))*(.5+.5*sin(time*1.5+st*90.))*smoothstep(.25,.4,r);
  return c; }
void main(){
  vec2 asp=vec2(res.x/res.y,1.), u=v; float edge=0.;
  for(int i=0;i<4;i++){ vec4 s=shock[i]; if(s.w<=0.)continue; vec2 d=(u-s.xy)*asp; float l=length(d), w=.05+s.z*.10;
    float k=(l-s.z)/w; float b=exp(-k*k)*s.w; u-=normalize(d+1e-5)/asp*b*.045; edge+=b; }
  float core=0.; vec3 tint=vec3(0);
  for(int i=0;i<3;i++){ vec4 s=lens[i]; if(s.w==0.)continue; vec2 d=(v-s.xy)*asp; float l=length(d)+1e-4, k=s.z/l;
    float g=exp(-pow(l/(s.z*3.4),2.)); float a=s.w*g*k*.55; float cs=cos(a*1.4),sn=sin(a*1.4); d=mat2(cs,-sn,sn,cs)*d; u+=((d*(1.-s.w*g*.55))-(v-s.xy)*asp)/asp*.9; 
    vec3 col=i==0?vec3(.16,.42,1.):i==1?vec3(1.,.13,.10):vec3(.66,.30,1.);
    float pulse=1.+.06*sin(time*17.+float(i)*2.); float ball=smoothstep(s.z*pulse,s.z*.82*pulse,l);
    float swirl=.6+.4*sin(atan(d.y,d.x)*5.+l*90./(.3+s.z)-time*(i==0?14.:-14.));
    tint+=col*(exp(-pow(l/(s.z*1.9),1.4))*1.15+ball*.7*swirl)+vec3(1)*smoothstep(s.z*.62,0.,l)*.95; core=max(core,ball); }
  vec2 e=px*1.4; vec3 c=texture(dye,u).rgb;
  vec3 cl=texture(dye,u-vec2(e.x,0)).rgb,cr=texture(dye,u+vec2(e.x,0)).rgb,ct=texture(dye,u+vec2(0,e.y)).rgb,cb=texture(dye,u-vec2(0,e.y)).rgb;
  float dx=length(cr)-length(cl), dy=length(ct)-length(cb); vec3 n=normalize(vec3(-dx,-dy,.42));
  float lit=clamp(dot(n,normalize(vec3(-.45,.65,.6)))+.36,.55,1.35); float spec=pow(max(dot(n,normalize(vec3(-.3,.62,.72))),0.),42.)*smoothstep(.05,.5,length(c))*.36;
  // Wet ink: a thin film that shifts colour where the surface turns away.
  float tilt=1.-n.z, body=smoothstep(.04,.45,length(c)); vec3 film=.5+.5*cos(6.2832*(tilt*1.7+vec3(.02,.36,.68)));
  c=c*lit+spec*(.7+.6*film)+film*pow(tilt,1.6)*body*.16;
  // Deep water: a slow light from above, barely moving.
  vec2 w=(u-.5)*asp; float sun=exp(-length((u-vec2(.30,1.12))*vec2(1.2,.95))*1.55); float cau=fbm(w*2.6+vec2(time*.035,-time*.05)); cau=pow(1.-abs(cau*2.-1.),5.);
  vec3 water=mix(vec3(.006,.078,.098),vec3(.012,.225,.235),sun*1.15)+vec3(.05,.32,.30)*cau*sun*.34;
  // Shafts of light from the surface, and specks drifting through them.
  if(deep<1.){ vec2 sd=(u-vec2(.24,1.22))*asp; float sa=atan(sd.x,-sd.y), sl=length(sd), t=time*(calm>.5?0.:.05);
    float shaft=noise(vec2(sa*9.+t*2.,t))*.6+noise(vec2(sa*23.-t*3.,t*1.7+4.))*.4; shaft=smoothstep(.42,.95,shaft)*exp(-sl*1.05)*smoothstep(.05,.35,sl);
    water+=vec3(.10,.42,.38)*shaft*.62;
    for(int i=0;i<2;i++){ float s=i==0?13.:23.; vec2 m=(v+(u-v)*1.5)*asp*s+vec2(time*(calm>.5?0.:.09)*(i==0?1.:-.6),time*(calm>.5?0.:.13)); vec2 g=floor(m), f=fract(m)-.5; float h1=hash(g+float(i)*17.); vec2 o2=vec2(hash(g+3.1),hash(g+7.7))-.5;
      float sp=smoothstep(.10-.03*float(i),.0,length(f-o2*.7))*step(.80,h1)*(.45+.55*sin(time*.7+h1*60.)); water+=vec3(.45,.85,.75)*max(sp,0.)*(.12+shaft*1.3)*(i==0?.55:.3); } }
  // The headline floats just under the surface and moves with the water.
  float letters=0.;
  if(wordsOn>.002){ vec2 wv=texture(vel,v).xy; float sway=calm>.5?0.:1.; vec2 bend=clamp(wv*2.6e-5,-.035,.035)+(u-v)*1.6+sway*vec2(sin(v.y*21.+time*.9),cos(v.x*17.+time*.7))*.0007;
    float d1=length(bend); vec2 a=v-bend; vec3 m=vec3(texture(words,a-bend*.10).r,texture(words,a).r,texture(words,a+bend*.10).r); float sh=texture(words,a+vec2(-.0035/asp.x,.0075)).r;
    letters=max(m.r,max(m.g,m.b))*wordsOn; water*=1.-sh*(1.-m.g)*.5*wordsOn;
    float gl=.86+.30*cau*sun+.20*smoothstep(.0,.03,d1); water=mix(water,m*vec3(1.75,2.45,2.15)*gl,clamp(m,0.,1.)*wordsOn); }
  if(deep>0.){ vec2 q=(u-heart)*asp; float r=length(q), a=atan(q.y,q.x); float R=deep*1.9, m=smoothstep(R,R-.10,length((v-heart)*asp));
    water=mix(water,beyond(q,r,a),m); water+=vec3(.75,.86,1.)*exp(-pow((length((v-heart)*asp)-R)*20.,2.))*(1.-smoothstep(.75,1.,deep))*1.4; }
  float have=1.-exp(-dot(c,vec3(.6))*1.5); have*=1.-letters*.62; c*=1.-letters*.35; vec3 col=water*(1.-have*.88)+c;
  col+=texture(bloom,u).rgb*.62; col+=vec3(.75,1.,.95)*edge*.10; col=mix(col,vec3(0),core*.35)+tint;
  col=mix(col,vec3(1.),flash);
  float vig=smoothstep(1.25,.35,length((v-.5)*vec2(1.05,1.))); col*=mix(.70,1.,vig);
  col=1.-exp(-col*1.22); col=pow(col,vec3(.94)); col+=(hash(gl_FragCoord.xy+fract(time))-.5)/190.;
  o=vec4(col,1.); }`;

export const DOTS_V = `#version 300 es
layout(location=0) in vec2 at; layout(location=1) in float size; layout(location=2) in float heat; layout(location=3) in float a; layout(location=4) in float hue;
uniform vec2 res; uniform float dpr,sparse; out vec4 c;` + RAMP + `
void main(){ vec2 q=at/res*2.-1.; gl_Position=vec4(q.x,-q.y,0,1); gl_PointSize=size*dpr*(2.6+heat*1.8);
  vec3 k=hue<-5.?vec3(.86,.93,1.):ramp(hue); c=vec4(mix(k,vec3(1.,.97,.9),heat*.55+.12),a*(.55+heat*.45)); }`;
export const DOTS_F = `#version 300 es
precision mediump float; in vec4 c; out vec4 o; void main(){ float d=length(gl_PointCoord-.5)*2.; float k=exp(-d*d*5.)*.9+smoothstep(.34,.12,d)*.7; o=vec4(c.rgb*c.a*k,0.); }`;

/** Glowing capsules, one per segment. */
export const LINE_V = `#version 300 es
layout(location=0) in vec2 p; layout(location=1) in vec4 ab; layout(location=2) in vec4 col; layout(location=3) in float w;
uniform vec2 res; out vec2 q; flat out vec4 seg; flat out vec4 c; flat out float wd;
void main(){ vec2 a=ab.xy,b=ab.zw,d=b-a; float l=length(d); vec2 t=l>0.?d/l:vec2(1,0),n=vec2(-t.y,t.x); float g=w*5.+2.;
  q=mix(a-t*g,b+t*g,p.x*.5+.5)+n*p.y*g; seg=ab; c=col; wd=w; vec2 s=q/res*2.-1.; gl_Position=vec4(s.x,-s.y,0,1); }`;
export const LINE_F = `#version 300 es
precision highp float; in vec2 q; flat in vec4 seg; flat in vec4 c; flat in float wd; out vec4 o;
void main(){ vec2 pa=q-seg.xy,ba=seg.zw-seg.xy; float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-4),0.,1.), d=length(pa-ba*h);
  float core=smoothstep(wd*.55+.6,wd*.55-.6,d), glow=exp(-d*d/(wd*wd*3.2)); 
  // A wet brush: solid colour with a bright spine, not a neon tube.
  float spine=smoothstep(wd*.30+.5,wd*.05,d); o=vec4((c.rgb*core*.92+vec3(1.,.97,.9)*spine*.42+c.rgb*glow*.34)*c.a,0.); }`;
