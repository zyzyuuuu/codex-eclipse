#version 330

uniform vec2 resolution;
uniform float time;
uniform float orbitPhase;
uniform sampler2D turnPaintA;
uniform sampler2D turnPaintB;
uniform sampler2D orbitReprojection;
uniform sampler3D pilotBody;
uniform sampler2D portrait;
uniform sampler2D portraitShut;
uniform sampler2D pilotHover;
uniform sampler2D pilotReach;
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
    float opened=ramp(.325,.49,t);
    float zoom=mix(4.36,4.06,ramp(.51,.88,t));
    vec2 iris=vec2(.649,.384);
    vec2 uv=iris+(p-vec2(.503,.533))/zoom+vec2(.002*sin(t*3.),.0012);
    float horizontal=(uv.x-iris.x)/.063;
    float curve=.396-.021*opened*(1.-.42*horizontal*horizontal);
    float lid=1.-ramp(curve-.007,curve+.007,uv.y);
    float edit=gauss(horizontal,1.13)*gauss(uv.y-iris.y,.044);
    vec3 closed=texture(portraitShut,uv).rgb;
    vec3 open=texture(portrait,uv).rgb;
    float blend=mix(opened,clamp(opened*1.55-.25*lid,0.,1.),edit);
    vec3 c=mix(closed,open,blend)*(.76+.22*ramp(.09,.48,t));
    c*=ramp(.0,.11,t);
    c+=GOLD*flare(p,vec2(.497,.529),.27)*gauss(t-.44,.089)*.51;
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

// Screen-space torso, projected body height and camera quarter-turns
// measured against the reference storyboard at the specified timestamps.
const int KEY_COUNT = 17;
const float cueTime[KEY_COUNT]=float[KEY_COUNT](
    .93,1.06,1.22,1.42,1.67,1.93,2.36,2.70,2.91,3.12,3.32,3.53,3.72,3.92,4.12,4.32,4.60
);
const vec3 cue[KEY_COUNT]=vec3[KEY_COUNT](
    vec3(.505,1.339,3.18), vec3(.505,1.123,2.46),
    vec3(.505,.828,1.51), vec3(.506,.671,1.012),
    vec3(.510,.608,.743), vec3(.509,.583,.618),
    vec3(.506,.579,.606), vec3(.504,.574,.607),
    vec3(.497,.563,.662), vec3(.505,.552,.808),
    vec3(.504,.539,1.012), vec3(.503,.541,1.212),
    vec3(.508,.531,1.158), vec3(.513,.524,1.143),
    vec3(.521,.533,1.212), vec3(.502,.573,1.439),
    vec3(.450,.699,1.558)
);
vec3 cameraCue(float t) {
    for(int i=0;i<KEY_COUNT-1;i++) {
        if (t>cueTime[i+1]) continue;
        int prior=max(0,i-1), next=min(KEY_COUNT-1,i+2);
        float width=cueTime[i+1]-cueTime[i];
        float u=clamp((t-cueTime[i])/width,0.,1.);
        float v=u*u, w=v*u;
        vec3 m=(cue[i+1]-cue[prior]) * width / (cueTime[i+1]-cueTime[prior]);
        vec3 n=(cue[next]-cue[i]) * width / (cueTime[next]-cueTime[i]);
        return (2.*w-3.*v+1.)*cue[i]+(w-2.*v+u)*m+(-2.*w+3.*v)*cue[i+1]+(w-v)*n;
    }
    return cue[KEY_COUNT-1];
}

Camera followCamera(float az,float height,float t) {
    float r=mix(7.0,3.22,ramp(.69,1.28,height));
    float pitch=.19+.94*gauss(t-3.57,.52);
    vec3 eye=vec3(sin(az)*r,pitch,cos(az)*r);
    vec3 forward=normalize(vec3(0.,.01,0.)-eye);
    vec3 side=normalize(cross(forward,vec3(0.,1.,0.)));
    vec3 up=cross(side,forward);
    float bank=.123*sin(az-.28);
    return Camera(eye,forward,cos(bank)*side+sin(bank)*up,-sin(bank)*side+cos(bank)*up,1.47);
}

vec4 reachPose(vec2 uv,float motion) {
    if(motion<=0.) return texture(pilotHover,uv);
    if(motion>=1.) return texture(pilotReach,uv);
    vec2 handDown=vec2(.275,.454), handUp=vec2(.223,.290);
    vec2 elbowDown=vec2(.350,.356), elbowUp=vec2(.344,.282);
    vec2 hand=mix(handDown,handUp,motion)+vec2(-.038,.019)*sin(PI*motion);
    vec2 elbow=mix(elbowDown,elbowUp,motion);
    float influence=gauss(length((uv-hand)*vec2(.86,1.)),.098);
    float bend=gauss(length((uv-elbow)*vec2(.88,1.)),.073)*(1.-influence);
    vec2 reference=uv-hand;
    vec2 downDetail=rot(reference,-.93*motion)*mix(vec2(1.),vec2(.68,.88),motion);
    vec2 upDetail=rot(reference,.93*(1.-motion))*mix(vec2(1.43,1.13),vec2(1.),motion);
    vec2 down=uv+(handDown-hand+downDetail-reference)*influence+(elbowDown-elbow)*bend;
    vec2 up=uv+(handUp-hand+upDetail-reference)*influence+(elbowUp-elbow)*bend;
    float blend=mix(motion,ramp(.33,.67,motion),max(influence,bend));
    return mix(texture(pilotHover,down),texture(pilotReach,up),blend);
}

vec4 idlePose(vec2 p,vec2 center,float height,float bank,float raise,float t) {
    vec2 d=rot(metric(p-center),-bank)/height;
    vec2 c=vec2(.50,.411);
    vec2 uv=vec2(d.x/.748,d.y)+c;
    float wind=ramp(.46,.93,uv.y);
    float wing=ramp(.20,.46,abs(uv.x-c.x))*(1.-ramp(.41,.59,uv.y));
    float folded=1.-ramp(1.36,2.41,t);
    uv.x=c.x+(uv.x-c.x)*(1.+.24*folded*wing);
    uv.y+=wing*(.020*sin(t*4.67+uv.x*7.4)-.023*folded);
    uv.x+=.019*wind*sin(t*5.2-uv.y*9.);
    if(!validUV(uv)) return vec4(0.);
    return reachPose(uv,raise);
}

const vec3 VOLUME_START=vec3(-.57,-.46,-.57);
const vec3 VOLUME_SPAN=vec3(1.14,1.08,1.14);

float atSurface(vec3 point) {
    float wings=ramp(.16,.42,abs(point.x))*(1.-ramp(-.04,.14,point.y));
    float wind=ramp(.10,.51,point.y)*ramp(.09,.27,abs(point.x));
    point.y+=.012*wings*sin(time*4.85+point.x*5.);
    point.z+=.011*wind*sin(time*5.2+point.y*7.4);
    vec3 uv=(point-VOLUME_START)/VOLUME_SPAN;
    if(any(lessThan(uv,vec3(0.))) || any(greaterThan(uv,vec3(1.))))
        return -.11;
    return texture(pilotBody,uv).r;
}

vec4 volumetricSkin(vec2 local,vec3 fabric,float angle) {
    if(local.y<-.46 || local.y>.62 || abs(local.x)>.64) return vec4(0.);
    vec2 side=vec2(cos(angle),sin(angle));
    vec3 eye=vec3(-side.y,0.,side.x);
    vec3 origin=vec3(side.x*local.x,local.y,side.y*local.x);
    float traveled=0.;
    float closest=-.10;
    vec3 point=origin;
    for(int i=0;i<100;i++){
        point=origin+eye*(.80-traveled);
        float d=atSurface(point);
        closest=max(closest,d);
        if(d>-.0007) break;
        traveled+=max(.006,-d*.76);
        if(traveled>1.61) break;
    }
    if(closest<-.002) return vec4(0.);
    float e=.0065;
    vec3 dx=vec3(e,0.,0.), dy=vec3(0.,e,0.), dz=vec3(0.,0.,e);
    vec3 slope=vec3(atSurface(point+dx)-atSurface(point-dx),
                    atSurface(point+dy)-atSurface(point-dy),
                    atSurface(point+dz)-atSurface(point-dz));
    vec3 n=length(slope)>.0005 ? -normalize(slope) : eye;
    float grazing=pow(1.-clamp(dot(n,eye),0.,1.),1.85);
    vec3 light=normalize(vec3(-.48,-.41,-.66));
    float face=max(0.,dot(n,light));
    float penumbra=ramp(2.83,3.21,time)*(1.-ramp(3.76,4.05,time));
    vec3 surface=fabric*(.77+.22*face)*(1.-.26*penumbra);
    surface+=COPPER*grazing*(.085+.30*face)+GOLD*grazing*pow(face,3.)*.124;
    return vec4(surface,smoothstep(-.002,-.00068,closest));
}

vec4 volumeTurn(vec2 p,vec2 center,float h,float bank,float phase) {
    vec2 local=rot(metric(p-center),-bank)/h;
    vec2 canvas=(local-vec2(-.69,-.53))/vec2(1.38,1.19);
    if(!validUV(canvas)) return vec4(0.);
    vec4 maps=texture(orbitReprojection,canvas);
    vec2 uvA=vec2(maps.x/1.26+.5,1.-(maps.y+.465)/1.095);
    vec2 uvB=vec2(maps.z/1.26+.5,1.-(maps.w+.465)/1.095);
    vec4 a=validUV(uvA) ? texture(turnPaintA,uvA) : vec4(0.);
    vec4 b=validUV(uvB) ? texture(turnPaintB,uvB) : vec4(0.);
    float k=ease(fract(phase));
    float va=a.a, vb=b.a;
    float material=mix(k,smoothstep(.03,.97,k+.26*(vb-va)),4.*k*(1.-k));
    float colorA=va*(1.-material), colorB=vb*material;
    float coverage=colorA+colorB;
    vec3 surface=(a.rgb*colorA+b.rgb*colorB)/max(coverage,.001);
    float opacity=smoothstep(.036,.89,max(coverage,mix(va,vb,k)));
    float angle=phase*PI*.25;
    surface=mix(vec3(.18,.105,.065),surface,smoothstep(.04,.65,coverage));
    vec4 body=volumetricSkin(local,surface,angle);
    float volumeWeight=ramp(2.76,3.03,time)*(1.-ramp(3.87,4.13,time));
    float solid=mix(opacity,body.a,volumeWeight);
    vec3 paint=mix(surface*opacity,body.rgb*body.a,volumeWeight)/max(.001,solid);
    return vec4(paint,solid);
}

vec3 backgroundArc(vec2 p,vec2 center,float radius,float flatten,float angle,float power,float t) {
    vec2 d=rot(metric(p-center),angle);
    d.y/=flatten;
    float r=length(d);
    float a=atan(d.y,d.x);
    float sections=.65+.35*pow(.52+.48*cos(a*3.+t),7.);
    float x=r-radius;
    vec3 rail=vec3(.37,.122,.056)*gauss(x,.031);
    rail+=GOLD*line(x-.016,.0035)*sections;
    rail+=COPPER*line(x+.018,.004)*.74;
    rail+=WHITE*line(x-.018,.0015)*.54*pow(max(0.,cos(a+t*1.4)),5.);
    return rail*power;
}

vec4 passingRail(vec2 p,float t,float start,float span,float direction,float tilt) {
    float phase=(t-start)/span;
    if(phase<=0.||phase>=1.) return vec4(0.);
    float sway=ramp(.0,1.,phase);
    float centerY=mix(-.48,1.48,direction>0. ? sway : 1.-sway);
    float d=p.y-centerY+(p.x-.50)*tilt + .085*(p.x-.50)*(p.x-.50);
    float width=(.035+.081*gauss(phase-.49,.22));
    float core=gauss(d,width*.58);
    float edges=line(d-width*.68,.008)+line(d+width*.68,.007);
    float stage=ramp(.03,.21,phase)*(1.-ramp(.77,1.,phase));
    vec3 glass=mix(vec3(.15,.073,.051),vec3(.56,.23,.10),core)+GOLD*edges*.64;
    return vec4(glass,(core*.67+edges*.37)*stage);
}

vec3 stagedAction(vec2 p,float t) {
    vec3 shot=cameraCue(t);
    float trackIn=ramp(2.56,2.77,t)*(1.-ramp(4.10,4.27,t));
    float arcHeight=.612+.648*ramp(2.61,4.22,t);
    shot.z=mix(shot.z,arcHeight,trackIn);
    float az=orbitPhase*PI*.25;
    float bank=.069*sin(az-.25);
    float incoming=ramp(3.90,4.57,t);
    Camera cam=followCamera(az,shot.z,t);
    vec3 ray=rayFor(p,cam);
    vec2 bg=rot(metric(p-.5),.162*sin(az*.91)) / vec2(ASPECT,1.);
    float room=1.04+.16*min(2.3,shot.z);
    bg=bg/room + vec2(.478+.073*sin(az),.472+.043*sin(az*.53));
    vec3 c=texture(eclipse,bg).rgb*(.73+.10*cos(az+.28));
    c+=dust(p,t,25.)*.28+dust(p+vec2(.27,.06),t*.53,14.)*.22;
    c+=track(ray,cam,-.56,1.36,.39,t,false)+track(ray,cam,.51,1.14,-.65,t,false);
    c+=debris(p,cam,t,false)*.61;

    float rings=ramp(1.23,2.59,t);
    c+=backgroundArc(p,vec2(.51,.48),.556,.37,.19+.22*sin(az+.4),.37+.41*rings,t);
    c+=backgroundArc(p,vec2(.50,.52),.799,.29,-.15+.21*sin(az-.3),.44+.31*rings,t+.74);
    c+=backgroundArc(p,vec2(.51,.51),.66,.72,.11*sin(az),.45*rings,t-1.1);

    float raise=ramp(4.11,4.43,t);
    float shade=1.-.17*gauss(t-3.52,.33);
    vec4 actor;
    float spin = ramp(2.65,2.88,t)*(1.-ramp(3.94,4.19,t));
    if(spin<=0.) {
        actor=idlePose(p,shot.xy,shot.z,bank,raise,t);
    } else {
        vec4 form=volumeTurn(p,shot.xy,shot.z,bank,orbitPhase);
        if(spin>=1.) actor=form;
        else {
            vec4 cel=idlePose(p,shot.xy,shot.z,bank,raise,t);
            float alpha=mix(cel.a,form.a,spin);
            vec3 paint=mix(cel.rgb*cel.a,form.rgb*form.a,spin)/max(alpha,.001);
            actor=vec4(paint,alpha);
        }
    }
    c=mix(c,actor.rgb*shade,actor.a);
    c+=track(ray,cam,-.56,1.36,.39,t,true)*.71;
    c+=debris(p,cam,t,true)*(.78-.39*incoming);

    vec4 railA=passingRail(p,t,2.58,.49,1.,-.34);
    vec4 railB=passingRail(p,t,2.97,.50,-1.,.28);
    vec4 railC=passingRail(p,t,3.36,.52,1.,-.50);
    c=mix(c,railA.rgb,railA.a);
    c=mix(c,railB.rgb,railB.a);
    c=mix(c,railC.rgb,railC.a*.83);

    vec2 palm=shot.xy+rot((vec2(.223,.290)-vec2(.50,.411))*vec2(shot.z*.748,shot.z),bank)/vec2(ASPECT,1.);
    c+=GOLD*flare(p,palm,.29)*ramp(4.25,4.61,t)*.58;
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
    float extend=(1.-ramp(4.47,5.12,t))*gauss(uv.x-.21,.24)*gauss(uv.y-.56,.31);
    uv+=extend*vec2(-.070,.042);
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
    if(t<1.036) {
        c=firstLook(p,t);
        if(t>.923) {
            float reveal=ramp(.923,1.036,t);
            c=mix(c,stagedAction(p,t),reveal);
            c+=COPPER*gauss(t-.970,.049)*.112;
        }
    } else if(t<4.71) {
        c=stagedAction(p,t);
        if(t>4.54) {
            float overlap=ramp(4.54,4.71,t);
            c=mix(c,gravityShot(p,t),overlap);
            c+=GOLD*flare(p,vec2(.272,.53),.39)*gauss(t-4.59,.060)*.44;
        }
    } else {
        c=gravityShot(p,t);
    }
    float vignette=1.-.27*pow(length((p-.5)*vec2(1.15,.94))/.74,2.);
    float grain=(hash(floor(gl_FragCoord.xy)+floor(t*60.)*.217)-.5)*.011;
    c=max(vec3(0.),c*vignette+grain*(1.-ramp(8.45,8.91,t)));
    c=c/(1.+.12*c);
    outputColor=vec4(c,1.);
}
