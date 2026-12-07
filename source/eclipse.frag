#version 330

uniform vec2 resolution;
uniform float time;
uniform sampler2D portrait;
uniform sampler2D pilotDive;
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

vec3 pilotPath(float t) {
    float glide=ramp(1.14,4.55,t);
    float dive=ramp(2.36,3.74,t)*(1.-ramp(4.08,4.91,t));
    return vec3(.63-1.16*glide+.17*sin(t*1.24), .68-.55*glide-.48*dive,
        .61+.52*glide);
}

Camera flightCamera(float t,vec3 pilotPosition) {
    float travel=ramp(.98,4.65,t);
    float duck=ramp(2.46,3.51,t)*(1.-ramp(3.77,4.74,t));
    float roll=.27*ramp(1.77,2.94,t)-.40*ramp(2.99,3.91,t)+.13*ramp(4.07,5.17,t);
    float pulse=gauss(t-3.38,.28);
    vec3 eye=vec3(-1.19+1.13*travel+.29*sin(PI*travel),
        .86-.53*travel-.80*duck, 7.82-5.04*travel);
    vec3 point=mix(vec3(.02,.32,.15),pilotPosition-vec3(.23,.10,0.),ramp(1.47,4.20,t));
    point+=vec3(.04*sin(t*26.),.039*cos(t*23.),0.)*pulse;
    vec3 aim=normalize(point-eye);
    vec3 right=normalize(cross(aim,vec3(0.,1.,0.)));
    vec3 up=cross(right,aim);
    return Camera(eye,aim,cos(roll)*right+sin(roll)*up,-sin(roll)*right+cos(roll)*up,1.53);
}

vec2 rotateArt(vec2 uv,vec2 hinge,float angle) {
    vec2 pixels=(uv-hinge)*vec2(1.5,1.);
    return hinge + rot(pixels,angle)/vec2(1.5,1.);
}

vec4 flyPose(vec2 p,vec2 center,float height,float roll,float t) {
    vec2 span=vec2(height*1.5,height);
    vec2 uv=rot(metric(p-center),-roll)/span+vec2(.323,.566);
    float strain=ramp(2.26,3.34,t)*(1.-ramp(3.63,4.29,t));
    float recover=ramp(3.51,4.87,t);
    float stroke=sin((t-1.0)*4.5);
    float wingNear=ramp(.38,.73,uv.x)*(1.-ramp(.42,.51,uv.y));
    float wingFar=(1.-ramp(.42,.61,uv.x))*(1.-ramp(.22,.33,uv.y));
    vec2 right=rotateArt(uv,vec2(.406,.415),
        (.18*stroke+.28*strain-.095*recover)*wingNear);
    vec2 left=rotateArt(right,vec2(.224,.236),
        (-.15*stroke-.13*strain+.074*recover)*wingFar);

    float cloth=ramp(.46,.83,uv.x)*ramp(.43,.59,uv.y)*(1.-ramp(.70,.89,uv.y));
    float tail=ramp(.59,.91,uv.x)*ramp(.63,.79,uv.y);
    left.y+=cloth*(.053*sin(6.7*t+uv.x*8.5)-.067*strain);
    left.y+=tail*.061*sin(4.2*t-uv.x*6.);
    float hand=(1.-ramp(.20,.32,uv.x))*ramp(.386,.49,uv.y)*(1.-ramp(.77,.86,uv.y));
    float tuck=(.21+.31*strain)*(1.-recover);
    vec2 posed=rotateArt(left,vec2(.279,.545),-tuck*hand);
    posed.x-=hand*(.036+.034*strain)*(1.-recover);
    float trailingLeg=ramp(.49,.67,uv.x)*ramp(.68,.82,uv.y);
    posed=rotateArt(posed,vec2(.458,.659),(.20*strain-.098*recover)*trailingLeg);
    if(!validUV(posed)) return vec4(0.);
    vec4 painted=texture(pilotDive,posed);
    float passing=ramp(3.27,3.53,t)*(1.-ramp(3.73,4.03,t));
    float outerWing=ramp(.52,.76,posed.x)*(1.-ramp(.39,.47,posed.y));
    painted.a*=1.-passing*outerWing*.83;
    return painted;
}

vec3 gate(vec3 ray,Camera cam,float z,float radius,float tilt,float phase) {
    if(cam.eye.z<=z || ray.z>-.01) return vec3(0.);
    float depth=(z-cam.eye.z)/ray.z;
    if(depth>.0 && depth<.065) return vec3(0.);
    vec3 hit=cam.eye+ray*depth;
    vec2 xy=rot(hit.xy-vec2(-.18,.23),tilt);
    xy.y/=.76;
    float a=atan(xy.y,xy.x), d=length(xy)-radius;
    float facet=fract((a+phase)*12./TAU);
    float section=ramp(.02,.055,facet)*(1.-ramp(.88,.95,facet));
    float shift=.22+.78*pow(max(0.,cos(a-.32-time*1.1)),3.);
    vec3 base=vec3(.086,.045,.035)*line(d,.062)*section;
    base+=GOLD*line(d-.041,.008)*shift*section;
    base+=COPPER*line(d+.043,.011)*(.45+.4*shift)*section;
    base+=COPPER*gauss(d,.089)*(.072+.28*shift);
    base+=WHITE*line(sin(a*55.),.13)*line(d+.077,.018)*.28*section;
    return base;
}

vec3 sparksInDepth(vec2 p,Camera cam,float t) {
    vec3 c=vec3(0.);
    for(int i=0;i<21;i++) {
        float id=float(i);
        float s=hash(vec2(id,50.2));
        float theta=id*2.39996+t*(.12+s*.12);
        float radius=1.12+.74*s;
        vec3 where=vec3(radius*cos(theta)-.29,radius*sin(theta)*.72+.13,1.47+5.*hash(vec2(id,21.5)));
        vec3 point=projectPoint(where,cam);
        if(point.z<.26 || point.z>5.4) continue;
        float size=(.012+.065*s)*cam.zoom/point.z;
        vec2 q=rot(metric(p-point.xy),theta-t*.67)/size;
        float facets=abs(q.x+.4*q.y)*.79+abs(q.y)*1.28;
        float silhouette=1.-smoothstep(.96,1.06,facets);
        float gleam=line(facets-1.,.17)*(.38+.52*s);
        vec3 side=mix(vec3(.074,.045,.040),vec3(.56,.27,.117),ramp(-.58,.50,q.x));
        c+=(side*silhouette+GOLD*gleam+COPPER*gauss(facets,1.55)*.12)*ramp(.25,.76,point.z);
    }
    return c;
}

vec4 passingWing(vec2 p,float t) {
    float pass=clamp((t-3.08)/1.01,0.,1.);
    float q=ramp(.0,1.,pass);
    float visible=ramp(.12,.28,pass)*(1.-ramp(.67,.96,pass));
    vec2 center=mix(vec2(1.19,.15),vec2(-.35,.85),q);
    float scale=mix(.66,2.53,ramp(.0,.78,pass));
    vec2 region=rot(metric(p-center),.42-.72*q)/vec2(scale*1.5,scale)+vec2(.72,.28);
    float crop=ramp(.458,.554,region.x)*(1.-ramp(.442,.485,region.y));
    if(!validUV(region) || crop<=0. || visible<=0.) return vec4(0.);
    vec4 wing=texture(pilotDive,region);
    vec3 ink=wing.rgb*vec3(.28,.22,.19)+COPPER*wing.rgb*.16;
    return vec4(ink,wing.a*crop*visible);
}

vec3 flightShot(vec2 p,float t) {
    float travel=ramp(.98,4.65,t);
    float align=ramp(4.62,5.28,t);
    vec3 actor=pilotPath(t);
    Camera cam=flightCamera(t,actor);
    vec3 ray=rayFor(p,cam);

    float skyRoll=.105*sin(2.5*PI*travel);
    vec2 bg=rot(metric(p-.5),skyRoll)/vec2(ASPECT,1.);
    bg=bg/(1.14+.15*travel) + vec2(.47+.089*sin(PI*travel),.473-.05*travel);
    vec3 c=texture(eclipse,bg).rgb*(.81-.15*travel);
    c+=dust(p,t,27.)*.29 + dust(p+vec2(.23,.05),t*.54,12.)*.25;
    c+=track(ray,cam,-.64,1.34,.2,t,false)+track(ray,cam,.57,1.17,-.45,t,false);
    c+=gate(ray,cam,.85,1.09,-.24,.12)*.73;
    c+=debris(p,cam,t,false)*.63;

    vec3 head=projectPoint(actor,cam);
    vec2 center=head.xy;
    float height=clamp(1.90/head.z,.28,.90);
    float bank=.11-.58*ramp(1.72,3.09,t)+.55*ramp(3.38,4.73,t);
    float closeBank=ramp(4.31,5.18,t);
    height=mix(height,1.03,closeBank);
    vec2 anchor=vec2(.323,.566);
    vec2 handDelta=rot((vec2(.125,.599)-anchor)*vec2(height*1.50,height),bank)/vec2(ASPECT,1.);
    center=mix(center,vec2(.251,.545)-handDelta,align);
    vec4 pilot=flyPose(p,center,height,bank,t);
    float sunlight=.85+.26*ramp(3.46,4.36,t);
    c=mix(c,pilot.rgb*vec3(1.07,.98,.89)*sunlight,pilot.a);

    c+=track(ray,cam,-.64,1.34,.2,t,true)*.82;
    c+=gate(ray,cam,4.43,1.03,.30,-.10);
    c+=gate(ray,cam,5.67,1.02,-.12,.08)*.67;
    c+=sparksInDepth(p,cam,t)*(.86-.47*align);

    vec4 wing=passingWing(p,t);
    c=mix(c,wing.rgb,wing.a);
    float streak=gauss(t-3.47,.30);
    float distance=length(metric(p-vec2(.53,.48)));
    c+=COPPER*streak*ramp(.31,1.04,distance)*.22*dust(p,t*2.,8.);

    float ignition=ramp(4.49,5.26,t);
    vec2 palm=center+handDelta;
    c+=GOLD*flare(p,palm,.34)*ignition*.68;
    c+=COPPER*gauss(length(metric(p-palm)),.071)*ignition*.36;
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
            c=mix(c,flightShot(p,t),ramp(-.04,.04,edge));
            c+=COPPER*gauss(edge,.052)*gauss(t-.98,.15)*.28;
        }
    } else if(t<5.28) {
        c=flightShot(p,t);
    } else {
        c=gravityShot(p,t);
    }
    float vignette=1.-.27*pow(length((p-.5)*vec2(1.15,.94))/.74,2.);
    float grain=(hash(floor(gl_FragCoord.xy)+floor(t*48.)*.217)-.5)*.011;
    c=max(vec3(0.),c*vignette+grain*(1.-ramp(8.45,8.91,t)));
    c=c/(1.+.12*c);
    outputColor=vec4(c,1.);
}
