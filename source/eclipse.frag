#version 330

uniform vec2 resolution;
uniform float time;
uniform sampler2D portrait;
uniform sampler2D pilot;
uniform sampler2D pilotLeft;
uniform sampler2D pilotBack;
uniform sampler2D pilotRight;
uniform sampler2D eclipse;
uniform sampler2D palmShot;
out vec4 outputColor;

const float PI = 3.14159265;
const float TAU = 6.28318531;
const float ASPECT = 16.0/9.0;
const vec3 COPPER = vec3(1., .37, .102);
const vec3 GOLD = vec3(1., .72, .385);
const vec3 WHITE = vec3(1., .91, .76);

float ease(float x) {
    x = clamp(x, 0., 1.);
    return x*x*(3.-2.*x);
}
float ramp(float a, float b, float t) { return ease((t-a)/(b-a)); }
float gauss(float x, float size) { float g=x/size; return exp(-g*g); }
float line(float distance, float width) { return 1.-smoothstep(width*.35,width,abs(distance)); }
float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
vec2 metric(vec2 uv) { return uv*vec2(ASPECT,1.); }
vec2 rot(vec2 v,float angle) {
    float s=sin(angle),c=cos(angle);
    return vec2(c*v.x-s*v.y,s*v.x+c*v.y);
}
bool validUV(vec2 uv) { return all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.))); }

float flare(vec2 p,vec2 center,float reach) {
    vec2 d=abs(metric(p-center));
    return gauss(d.x,reach)*gauss(d.y,reach*.037)
         +.39*gauss(d.y,reach*.43)*gauss(d.x,reach*.032)
         +.66*gauss(length(d),reach*.10);
}

vec3 dust(vec2 p,float t,float scale) {
    vec2 q=metric(p-.5)*scale + vec2(-t*.46,t*.13);
    vec2 cell=floor(q);
    float a=hash(cell);
    vec2 d=fract(q)-mix(vec2(.09),vec2(.89),vec2(a,hash(cell+47.3)));
    float light=(.18+.82*a)*(.72+.28*sin(a*37.+t*3.))*exp(-length(d)/(.027+.014*a));
    return light*mix(vec3(.38,.48,.69),GOLD,.8*a);
}

vec3 firstLook(vec2 p,float t) {
    vec2 anchor=vec2(.65,.39);
    vec2 uv=anchor+(p-anchor)/(1.045+.105*ramp(0.,1.,t))+vec2(.018*t,-.009);
    vec3 c=texture(portrait,uv).rgb;
    c*=ramp(.015,.28,t)*(.78+.22*ramp(.27,.84,t));
    c+=GOLD*flare(p,vec2(.651,.385),.16)*gauss(t-.64,.16)*.27;
    return c;
}

struct Camera {
    vec3 eye;
    vec3 ahead;
    vec3 right;
    vec3 up;
    float zoom;
};

Camera orbitCamera(float az,float t) {
    float banking=.10*sin(az-.44);
    float distance=3.65+.22*cos(az-.7)-.27*ramp(4.41,5.37,t);
    vec3 eye=vec3(sin(az)*distance,.82+.69*sin(az*.5+.24),cos(az)*distance);
    vec3 ahead=normalize(vec3(0.,-.04,0.)-eye);
    vec3 side=normalize(cross(ahead,vec3(0.,1.,0.)));
    vec3 up=cross(side,ahead);
    return Camera(eye,ahead,cos(banking)*side+sin(banking)*up,
        -sin(banking)*side+cos(banking)*up,1.54);
}

vec3 rayFor(vec2 p,Camera camera) {
    vec2 d=metric(p-.5);
    return normalize(camera.ahead*camera.zoom+camera.right*d.x-camera.up*d.y);
}

vec3 projectPoint(vec3 q,Camera camera) {
    vec3 v=q-camera.eye;
    float depth=dot(v,camera.ahead);
    float z=max(.21,depth);
    return vec3(.5+vec2(dot(v,camera.right)/ASPECT,-dot(v,camera.up))*camera.zoom/z,depth);
}

vec3 track(vec3 ray,Camera cam,float height,float radius,float offset,float t,bool front) {
    if(abs(ray.y)<.0001) return vec3(0.);
    float depth=(height-cam.eye.y)/ray.y;
    if(depth<.40 || depth>8.) return vec3(0.);
    vec3 q=cam.eye+ray*depth;
    bool near=dot(q,cam.ahead)<0.;
    if(near!=front) return vec3(0.);
    vec2 plane=rot(q.xz,offset);
    float angle=atan(plane.y,plane.x);
    float dist=length(plane)-radius;
    float teeth=fract((angle+.13*t)*9./TAU);
    float segment=ramp(.04,.10,teeth)*(1.-ramp(.80,.91,teeth));
    float edges=line(dist-.023,.005)+line(dist+.026,.004)*.51;
    float glint=pow(max(.0,cos(angle-1.77*t+offset)),12.);
    float ticks=line(sin(angle*44.),.20)*line(dist-.044,.013);
    vec3 c=vec3(.18,.098,.058)*line(dist,.024)*segment;
    c+=GOLD*edges*segment*(.23+.64*glint);
    c+=COPPER*gauss(dist,.045)*(.073+.28*glint);
    c+=vec3(.44,.55,.73)*ticks*.33*segment;
    return c * (near ? .89 : .67);
}

vec3 debris(vec2 p,Camera cam,float t,bool front) {
    vec3 c=vec3(0.);
    for(int i=0;i<17;i++) {
        float id=float(i), s=hash(vec2(id,81.7));
        float theta=id*2.39996 + t*(.090+s*.15);
        float radius=1.23+s*.96;
        vec3 loc=vec3(radius*cos(theta),-.82+1.74*hash(vec2(id,23.6)),radius*sin(theta));
        vec3 point=projectPoint(loc,cam);
        if(point.z<.23 || (dot(loc,cam.ahead)<0.)!=front) continue;
        float size=(.016+s*.051)*cam.zoom/point.z;
        vec2 d=rot(metric(p-point.xy), theta+t*.37)/size;
        float cut=abs(d.x+.32*d.y)*.89+abs(d.y)*1.34;
        float silhouette=1.-smoothstep(.96,1.06,cut);
        vec3 tone=mix(vec3(.095,.045,.022),vec3(.51,.25,.13),ramp(-.4,.4,d.x));
        float face=line(cut-1.,.13)*(.28+.56*s);
        c+=(tone*silhouette + GOLD*face + COPPER*gauss(cut,2.)*.11) * (front ? 1. : .51);
    }
    return c;
}

vec2 torsoAnchor(int view) {
    if(view==1) return vec2(.316,.423);
    if(view==2) return vec2(.510,.430);
    if(view==3) return vec2(.646,.409);
    return vec2(.515,.445);
}

vec4 pose(vec2 p,vec2 center,float height,float bank,int view,float yawOffset,float t) {
    vec2 v=rot(metric(p-center),-bank);
    vec2 uv=v/vec2(height*.918,height) + torsoAnchor(view);
    float wing=ramp(.20,.47,abs(uv.x-.49))*(1.-ramp(.47,.86,uv.y));
    float cloth=ramp(.47,.94,uv.y);
    uv.x+=.033*yawOffset*(uv.y-.38)+(.016*cloth+.006*wing)*sin(t*3.7-uv.y*5.);
    uv.y+=.021*wing*sin(t*3.6 + uv.x*5.) + .013*yawOffset*(uv.x-.52);
    if(!validUV(uv)) return vec4(0.);
    if(view==1) return texture(pilotLeft,uv);
    if(view==2) return texture(pilotBack,uv);
    if(view==3) return texture(pilotRight,uv);
    return texture(pilot,uv);
}

vec3 orbitShot(vec2 p,float t) {
    float f=clamp((t-1.02)/(5.25-1.02),0.,1.);
    float az=TAU*mix(f,ease(f),.34);
    float stepAz=az/TAU*4.;
    int sector=int(floor(stepAz))%4;
    float phase=fract(stepAz);
    float bank=.095*sin(az+.5)-.065*ramp(4.62,5.29,t);
    Camera cam=orbitCamera(az,t);
    vec3 ray=rayFor(p,cam);

    vec2 back=rot(metric(p-.5), .069*sin(az-.35)) / vec2(ASPECT,1.);
    back=back/(1.17+.10*sin(az*.5)) + vec2(.482+.073*sin(az+.44),.485+.030*cos(az));
    vec3 c=texture(eclipse,back).rgb*(.72+.12*cos(az+.24));
    c+=dust(p,t,26.)*.27 + dust(p+vec2(.23,.05),t*.45,12.)*.32;
    c+=track(ray,cam,-.64,1.34,.2,t,false)+track(ray,cam,.57,1.17,-.45,t,false);
    c+=debris(p,cam,t,false);

    vec2 hero=vec2(.518+.028*sin(az+.58),.476+.019*sin(az*1.17-.35));
    float height=mix(.93,.761,ramp(1.0,1.71,t))+.096*ramp(4.45,5.31,t)+.027*sin(az-.42);
    float flip=.5 + (p.x-.51)*.27 + (p.y-.5)*.08;
    float morph=ramp(flip-.097,flip+.097,phase);
    vec4 u=pose(p,hero,height,bank,sector,phase,t);
    vec4 v=pose(p,hero,height,bank,(sector+1)%4,phase-1.,t);
    vec3 stageLight=vec3(1.04,.98,.91)*(1.03-.15*sin(az/2.));
    vec3 before=mix(c,u.rgb*stageLight,u.a);
    vec3 after=mix(c,v.rgb*stageLight,v.a);
    c=mix(before,after,morph);

    c+=track(ray,cam,-.64,1.34,.2,t,true)+track(ray,cam,.57,1.17,-.45,t,true);
    c+=debris(p,cam,t,true);
    // A close ridge slides across frame as the camera rounds the long wings.
    float wingPass=gauss(phase-.5,.087);
    float tilt=rot(metric(p-vec2(.50,.46)),-.42+.10*cos(az)).x;
    float edge=tilt-(.58-(phase-.31)*3.05);
    float wingShadow=gauss(edge,.43)*wingPass;
    c*=1.-.62*wingShadow;
    c+=COPPER*gauss(edge-.22,.012)*wingPass*(.12+.19*gauss(p.y-.44,.36));
    float signal=ramp(4.53,5.22,t);
    vec2 palm=hero + rot((vec2(.198,.285)-torsoAnchor(0))*vec2(height*.918,height),bank)/vec2(ASPECT,1.);
    c+=GOLD*flare(p,palm,.34)*signal*.67;
    c+=COPPER*gauss(length(metric(p-palm)),.093)*signal*.58;
    return c;
}

vec3 infall(vec2 p,vec2 center,float hole,float t,float intensity) {
    vec3 c=vec3(0.);
    for(int idx=0;idx<19;idx++) {
        float i=float(idx);
        float seed=hash(vec2(i,27.7));
        float age=fract(t*(.37+.31*seed)+i*.29382);
        float r=hole*(1.18+.19*seed)+(.077+.47*seed)*(1.-age)*(1.-age);
        float a=i*2.39996 + 3.4*age + t*1.3;
        vec2 pos=center+vec2(cos(a)*r/ASPECT,sin(a)*r);
        vec2 d=rot(metric(p-pos),-a);
        float spark=gauss(d.x,.004+seed*.003)*gauss(d.y,.009+.041*age);
        c+=spark*mix(COPPER,WHITE,seed)*sin(PI*age)*intensity*(.28+.55*seed);
    }
    return c;
}

vec3 gravityShot(vec2 p,float t) {
    float kindle=ramp(5.35,6.76,t);
    float approach=ramp(6.45,8.27,t);
    float gulp=ramp(7.66,8.66,t);
    vec2 anchor=vec2(.269,.535);
    vec2 center=mix(anchor,vec2(.50,.50),ramp(5.89,7.94,t));
    center.y-=.032*kindle*(1.-approach);
    float zoom=1.05+.28*ramp(5.37,6.38,t)+1.83*pow(approach,1.5);
    vec2 d=metric(p-center);
    float r=max(.00001,length(d)), a=atan(d.y,d.x);
    float radius=(.018+.056*kindle)*zoom + 1.15*gulp;
    float space=r-radius;
    float visible=ramp(5.31,5.80,t);
    float shutter=1.-ramp(8.43,8.94,t);

    // Tangential deflection bends the background, then fills the view as we cross the horizon.
    float deflect=.011*visible/r + .066*kindle*gauss(space-radius*.12,max(.036,radius*.60));
    vec2 bent=rot(d,deflect*1.36/max(.27,r*2.8));
    bent-=d/r*deflect*max(.28,1.-gulp);
    vec2 uv=anchor + bent/vec2(ASPECT,1.)/zoom + vec2(.017*(1.-approach),.027*(1.-kindle));
    vec3 c=texture(palmShot,uv).rgb*(.93-.23*approach)*shutter;
    c+=dust(p+.15,t,16.)*.27*shutter;

    float lens=gauss(space,max(.006,radius*.086));
    float rim=line(space,max(.0017,radius*.023));
    float spin=pow(.51+.49*sin(a*4.0-t*17.3+r*43.0),3.);
    float irregular=.72+.28*sin(a*9.+t*11.)*sin(a*14.-t*6.);
    vec3 corona=GOLD*rim*(.48+.47*spin)+COPPER*lens*(.48+.55*irregular);
    corona+=COPPER*gauss(space-radius*.125,max(.015,radius*.20))*.27;
    vec2 disk=rot(d,.26-.35*approach);
    float plane=length(disk/vec2(1.33,.31+.08*approach));
    float arcFront=ramp(-.020,.026,disk.y);
    float diskRadius=radius*(1.20+.13*sin(.78*t));
    float diskLane=gauss(plane-diskRadius,max(.011,radius*.18));
    float streak=pow(.52+.48*cos(a*4.+r*83.-t*17.),4.);
    vec3 ring=(COPPER*.50+GOLD*streak*.76)*diskLane;
    c+=ring*visible*shutter*(1.-arcFront);
    c*=1.-visible*(1.-smoothstep(-.0025,.0025,space));
    c+=(corona+ring*arcFront*.85)*visible*shutter;
    c+=infall(p,center,radius,t,kindle*shutter*(1.-.84*gulp));
    c+=GOLD*flare(p,center-vec2(radius*.44/ASPECT,.033),.21+.26*approach)*visible*shutter*.24;

    float burst=gauss(t-5.32,.108);
    c+=COPPER*burst*.14 + GOLD*flare(p,center,.41)*burst*.39;
    return c;
}

void main() {
    vec2 p=vec2(gl_FragCoord.x/resolution.x,1.-gl_FragCoord.y/resolution.y);
    float t=time;
    vec3 c;
    if(t<1.18) {
        c=firstLook(p,t);
        if(t>.81) {
            float shutter=ramp(.81,1.15,t);
            float edge=shutter*1.45-.24-dot(p,vec2(.54,.47));
            c=mix(c,orbitShot(p,t),ramp(-.04,.04,edge));
            c+=COPPER*gauss(edge,.052)*gauss(t-.98,.15)*.28;
        }
    } else if(t<5.28) {
        float follow=ramp(4.82,5.28,t);
        vec2 closePoint=vec2(.391,.352) + (p-vec2(.251,.543))/(1.+.82*follow);
        c=orbitShot(mix(p,closePoint,follow),t);
    } else {
        c=gravityShot(p,t);
    }
    float vignette=1.-.27*pow(length((p-.5)*vec2(1.15,.94))/.74,2.);
    float grain=(hash(floor(gl_FragCoord.xy)+floor(t*48.)*.217)-.5)*.011;
    c=max(vec3(0.),c*vignette+grain*(1.-ramp(8.45,8.91,t)));
    c=c/(1.+.12*c);
    outputColor=vec4(c,1.);
}
