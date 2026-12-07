#version 330

uniform vec2 resolution;
uniform float time;
uniform sampler2D portrait;
uniform sampler2D pilot;
uniform sampler2D eclipse;
uniform sampler2D palmShot;
out vec4 outputColor;

const float PI = 3.14159265;
const float TAU = 2.0 * PI;
const float ASPECT = 16.0 / 9.0;
const vec3 AMBER = vec3(1.0, .39, .095);
const vec3 GOLD = vec3(1.0, .73, .41);
const vec3 ICE = vec3(.45, .65, .91);

float ease(float a) {
    a = clamp(a, 0.0, 1.0);
    return a * a * (3.0 - 2.0 * a);
}
float ramp(float a, float b, float v) { return ease((v - a) / (b - a)); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 rotateBy(vec2 p, float a) {
    float c = cos(a), s = sin(a);
    return vec2(c*p.x - s*p.y, s*p.x + c*p.y);
}
vec2 units(vec2 p) { return p * vec2(ASPECT, 1.0); }
bool inImage(vec2 p) { return all(greaterThanEqual(p, vec2(0.0))) && all(lessThanEqual(p, vec2(1.0))); }
float gauss(float x, float width) { float r = x / width; return exp(-r*r); }
float stripe(float d, float width) { return 1.0 - smoothstep(width*.35, width, abs(d)); }
float starRay(vec2 p, vec2 origin, float size) {
    vec2 d = abs(units(p-origin));
    float glint = gauss(d.y, size*.035) * gauss(d.x, size)
                + .42 * gauss(d.x, size*.035) * gauss(d.y, size*.43);
    return glint + .9 * gauss(length(d), size*.08);
}

vec3 dust(vec2 p, float t, float zoom, float hot) {
    vec2 q = units(p - .5) * zoom + vec2(t*.23, t*.38);
    vec2 id = floor(q);
    float a = hash21(id);
    vec2 jitter = vec2(a, hash21(id + 61.53));
    vec2 loc = fract(q) - mix(vec2(.12), vec2(.88), jitter);
    float brightness = (0.25 + .75 * pow(a, 3.0)) * (.73 + .27*sin(t*5.2 + a*53.0));
    float dotLight = exp(-length(loc) / (.025 + a*.027));
    float streak = gauss(loc.x, .013) * gauss(loc.y, (.025 + hot*.16)*a + .018);
    return (dotLight*.50 + streak*.46) * brightness * mix(ICE, GOLD, .45 + .55*a);
}

vec3 ring(vec2 p, vec2 center, float radius, float flatten, float tilt, float phase, float gain) {
    vec2 v = rotateBy(units(p-center), tilt);
    v.y /= flatten;
    float dist = length(v);
    float ang = atan(v.y, v.x);
    float edge = dist - radius;
    float slot = fract((ang + phase) * 6.0 / TAU);
    float gap = smoothstep(.04,.08,slot) * (1.0-smoothstep(.86,.92,slot));
    float band = stripe(edge, .021) * gap;
    float lit = .40 + .60*smoothstep(-.92, 1.0, sin(ang + .75));
    vec3 metal = mix(vec3(.025,.028,.047), vec3(.39,.20,.12), lit);
    vec3 sum = band * metal * (.66+.34*sin(ang*36.0 + phase));
    float slim = stripe(edge-.016, .0023)*gap + .64*stripe(edge+.015, .0018)*gap;
    float spark = pow(max(0.0, cos(ang+phase*1.4)), 17.0);
    sum += GOLD * slim * (.20 + .75 * spark);
    sum += AMBER * gauss(edge-.014, .017) * (.032 + spark*.30);
    float spoke = stripe(sin((ang + phase) * 42.0), .18) * stripe(edge + .031, .008);
    sum += ICE * spoke * .16 * gap;
    return sum*gain;
}

vec3 shardField(vec2 p, float t, float flare) {
    vec3 result = vec3(0.0);
    for (int i=0; i<15; ++i) {
        float a = float(i);
        float seed = hash21(vec2(a, 83.0));
        float turn = a*2.39996 + t*(.19 + .20*seed);
        float depth = .5 + .5*sin(turn);
        vec2 pos = vec2(.50,.49) + (vec2(.48,.34)+vec2(.09,.19)*seed) * vec2(cos(turn),sin(turn*1.35));
        pos = mix(pos, vec2(.5), .37*flare*(.2+seed));
        float size = (.007+seed*.022) * (.6+.7*depth);
        vec2 q = rotateBy(units(p-pos), turn + t*.6 + a);
        vec2 n = q / size;
        float d = abs(n.x + .30*n.y) * 1.6 + abs(n.y);
        float inside = 1.0-smoothstep(.95, 1.06, d);
        vec3 face = mix(vec3(.07,.034,.02), vec3(.72,.37,.15), step(0.0,n.x)*.65+seed*.24);
        float glint = stripe(d-1.0, .11) * (.35 + .65*depth) + .16*gauss(d, 1.7);
        result += (face*inside + GOLD*glint*.45) * (.45+.55*depth);
    }
    return result;
}

vec3 portraitShot(vec2 p, float t) {
    float push = 1.04 + .15*ramp(0.05,1.40,t);
    vec2 optical = vec2(.65,.43);
    vec2 q = optical+(p-optical)/push + vec2(-.025 + .035*t, .009*cos(t*2.0));
    vec3 ink = texture(portrait, q).rgb;
    float startup = ramp(.035,.33,t);
    float irisLight = gauss(t-.77,.17);
    vec2 eye = vec2(.662 - .032*t,.378);
    ink *= startup * (.81 + .19*ramp(.34,1.23,t));
    ink += AMBER * (.43*starRay(p,eye,.10) * irisLight);
    ink += GOLD*dust(p + vec2(.2,0.0), t, 16.0, .09)*.13*startup;
    return ink;
}

void pilotPose(float t, out vec2 c, out float height, out float angle) {
    float pull = 1.0-pow(1.0-ramp(1.24,2.48,t), 2.3);
    float drift = ramp(2.68,4.90,t);
    c = vec2(.535 - .128*drift + .032*sin((t-1.35)*1.4),
             .53 + .041*sin((t-1.05)*1.7) + .008*drift);
    height = mix(1.045, .748, pull) + .092*drift;
    angle = mix(-.18, .051, pull) - .105*drift + .051*sin(t*1.35);
}

vec3 fieldShot(vec2 p, float t) {
    float pull = ramp(1.24, 2.90, t);
    float charge = ramp(3.34,4.32,t) * (1.0-ramp(4.63,5.32,t));
    float melt = ramp(5.07,6.5,t);
    vec2 q = rotateBy(units(p-.5), .058*cos(t*.82) + .028*pull);
    q = q / vec2(ASPECT,1.0) / (1.19+.098*pull) + vec2(.487 + .042*sin(t*.47),.475);
    vec3 scene = texture(eclipse, q).rgb * (.69+.25*pull);
    scene += .20*dust(p,t,13.5,.12) + .27*dust(p + vec2(.08,.13), t+3., 27.0,.06);

    vec2 orbitCenter = vec2(.50+.046*sin(t*.56), .472);
    scene += ring(p, orbitCenter, .473, .77, -.21 + t*.055, t*.38,.84);
    scene += ring(p, orbitCenter + vec2(.018,.018), .63, .44,.34-t*.11,-t*.39,.80);
    scene += ring(p, orbitCenter, .396, .94, .18, -t*.35,.64);
    scene += AMBER * starRay(p, vec2(.323,.616),.45) * (.032 + charge*.10);

    vec2 center;
    float height, angle;
    pilotPose(t, center, height, angle);
    vec2 hcoords = rotateBy(units(p-center), -angle);
    vec2 span = vec2(height * .918, height);
    vec2 bodyUV = hcoords / span + .5;
    float wing = smoothstep(.20,.49,abs(bodyUV.x-.50)) * (1.0-smoothstep(.57,.85,bodyUV.y));
    float cloth = smoothstep(.48,1.0,bodyUV.y);
    bodyUV.y += .022*wing*sin(t*4.2 + bodyUV.x*3.9) + .009*cloth*sin(t*4.8 + bodyUV.x*9.6);
    bodyUV.x += (.020*cloth+.007*wing) * sin(t*3.5 - bodyUV.y*6.3);
    vec4 actor = inImage(bodyUV) ? texture(pilot, bodyUV) : vec4(0.0);
    float crossed = ramp(5.02,5.87,t);
    vec3 actorLight = actor.rgb * (.82 + .22*ramp(1.39,2.05,t)) + vec3(.15,.058,.018)*charge;
    scene = mix(scene, actorLight, actor.a*(1.0-crossed));

    vec2 palm = center + rotateBy((vec2(.207,.286)-.5)*span, angle) / vec2(ASPECT,1.0);
    vec2 focal = mix(palm,vec2(.5,.507),ramp(4.52,5.22,t));
    vec2 d = units(p-focal);
    float orb = length(d), azimuth = atan(d.y,d.x);
    float size = .010 + charge*.041;
    float released = ramp(4.66,5.20,t)*(1.0-ramp(5.25,5.66,t));
    vec3 pulse = AMBER*gauss(orb,size*1.14)*(.56*charge+released*.70);
    pulse += GOLD*gauss(orb,size*.30)*(.62*charge+released*.97);
    pulse += GOLD*starRay(p,focal,.25)*(.24*charge+released*.62);
    pulse += GOLD*stripe(orb-size*1.4,.0023)*(.48+.52*cos(azimuth*4.0+t*11.0))*charge;
    pulse += AMBER*gauss(orb-size*2.2,.0075)*(.30+.65*max(0.0,cos(azimuth*3.0-t*11.0)))*charge;
    float wave = ramp(4.50,4.78,t)*(1.0-ramp(4.87,5.35,t));
    pulse += AMBER*gauss(orb - .54*ramp(4.44,5.29,t), .021) * wave*.62;
    scene += pulse;
    scene += shardField(p,t,charge) * (1.0-.92*melt);
    scene += .21*dust(p+vec2(.11,.06), t*1.25, 7.0,.19+charge*.8);
    float rush = ramp(1.27,1.55,t) * (1.0-ramp(1.59,1.91,t));
    vec2 v = units(p-.5);
    float r = length(v), a = atan(v.y,v.x);
    float channels = pow(hash21(vec2(floor(a*71.0),6.9)),7.0);
    scene += GOLD*rush*channels*ramp(.28, .94, r)*.82;
    return scene;
}

float chamferBox(vec2 v, vec2 halfSize, float cut) {
    vec2 d=abs(v)-halfSize;
    return max(max(d.x,d.y),(d.x+d.y+cut)*.7071);
}

vec3 handShot(vec2 p, float t) {
    float stage=ramp(3.32,4.63,t);
    float push=1.025+.105*stage;
    vec2 focal=vec2(.250,.562);
    vec2 q=focal+(p-focal)/push + vec2(.027*(1.0-stage),.009*(1.0-stage));
    vec3 c=texture(palmShot,q).rgb*.92;
    float build=ramp(3.46,4.40,t);
    vec2 knot=focal+vec2(.031*stage,-.080*stage);
    vec2 d=units(p-knot);
    float r=length(d), a=atan(d.y,d.x);
    float ignite=gauss(t-4.53,.096);
    float knotSize=.072*build;
    float pathA=fract(a/TAU+.5+t*1.8);
    float pathB=fract(-a/TAU+.83+t*1.3);
    float tremor=.88+.12*cos(t*68.0);
    c+=AMBER*gauss(r,.144)*build*.55;
    c+=GOLD*gauss(r,.012+.007*build)*build*(.73+ignite);
    c+=GOLD*.74*starRay(p,knot,.45)*build*build;
    c+=AMBER*stripe(r-knotSize,.002)*(.27+.73*pathA)*build*tremor;
    c+=GOLD*stripe(r-knotSize*1.23,.0017)*(.25+.61*pathB)*build;
    float wind=sin(a*6.+t*13.4+r*45.0)*.010;
    c+=AMBER*gauss(r-knotSize*1.53+wind,.0045)*pow(pathA,5.0)*build*.80;
    c+=AMBER*gauss(r-knotSize*1.77,.012)*ignite*.73;
    c+=shardField(p+vec2(.22,-.035),t*1.32,build)*(.15+.48*build);
    c+=dust(p+vec2(.17,.10),t+4.3,13.,.15+build)*(.28+.36*build);
    return c;
}

vec3 arrival(vec3 scene, vec2 p, float t) {
    float opening = ramp(5.06,5.99,t);
    float zooming = ramp(5.88,7.45,t);
    float switchOn = ramp(4.99,5.22,t);
    float corner = mix(.022,.001,zooming);
    vec2 center = vec2(.50,.507);
    vec2 pLocal=units(p-center);
    vec2 halfSize=vec2(mix(.016,.323, ramp(5.04,5.49,t))*ASPECT,
                        mix(.0025,.300, opening));
    halfSize=mix(halfSize,vec2(ASPECT*.528,.534),zooming);
    float edge=chamferBox(pLocal,halfSize,corner*opening);
    float border=stripe(edge,.0027);
    float nearCorner=max(abs(pLocal.x)-halfSize.x+.09,abs(pLocal.y)-halfSize.y+.09);
    float accent=smoothstep(.020,.085,nearCorner)*smoothstep(.006,.049,abs(pLocal.x)*abs(pLocal.y));
    float inside=1.0-smoothstep(-.003,.001,edge);
    vec3 surface=mix(vec3(.017,.016,.022),vec3(.058,.035,.029),gauss(pLocal.y-.31,.41));
    float baseFade=1.0-.78*zooming;
    vec3 c=mix(scene*baseFade,surface,inside*switchOn*.97);
    c+=AMBER*gauss(edge,.012)*.47*switchOn*(1.0-zooming);
    c+=mix(GOLD,vec3(1.0,.87,.67),accent)*border*(.42+.45*accent)*switchOn*(1.0-.84*zooming);
    c+=GOLD*starRay(p,vec2(.50+.325*opening,.507),.16)*.21*switchOn*(1.0-zooming);
    return mix(scene,c,switchOn);
}

void main() {
    vec2 p=vec2(gl_FragCoord.x/resolution.x,1.0-gl_FragCoord.y/resolution.y);
    float t=time;
    vec3 c;
    if (t<1.77) {
        c=portraitShot(p,t);
        if(t>=1.21) {
            float diagonal=clamp(dot(p-vec2(.5),vec2(.54,-.80))+.50,0.0,1.0);
            float marker=mix(-.25,1.25,ramp(1.21,1.66,t));
            float distance=marker-diagonal;
            float split=ramp(-.055,.055,distance);
            c=mix(c,fieldShot(p,t),split);
            c+=GOLD*gauss(distance,.047)*gauss(t-1.45,.163)*(.22+.19*starRay(p,vec2(.61,.386),.55));
        }
    } else if(t>=3.38 && t<4.56) {
        c=handShot(p,t);
    } else {
        c=fieldShot(p,t);
        c+=AMBER*gauss(t-4.56,.095)*(.20+.44*starRay(p,vec2(.28,.44),.79));
    }
    if(t>4.98) c=arrival(c,p,t);
    float vignette=1.0-.32*pow(length((p-.5)*vec2(1.1,.97))/.74,2.0);
    float textureGrain=hash21(floor(gl_FragCoord.xy)+floor(t*48.0)*.217)-.5;
    c=max(vec3(0.0),c*vignette+textureGrain*.016);
    c=c/(1.0+.11*c);
    c*=1.0-ramp(7.50,7.78,t);
    outputColor=vec4(c,1.0);
}
