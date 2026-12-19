import { batchSize, rowSize } from './batch'
import { celebrationShader } from './celebration'

export const vertex = /* glsl */ `
precision highp float;
precision highp int;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform float clockTime, grow, depart, aspect, pixelHeight, atlasSide, detail, titleScale, daylight;
uniform vec4 flowers[16];
in vec3 position;
uniform int activeCount,rows;
uniform highp sampler2D poseA,poseB,poseC,source,sheet,pigment,frames,celebrationTable,landing;
vec3 axis(ivec2 address,int band){
  return (texelFetch(frames,address+ivec2(0,rows*band),0).rgb*255.-128.)/127.;
}
out vec4 color;
out vec2 uv;
out float paperMix, pixelSize;

${celebrationShader}

vec3 hash3(uint x){
  uvec3 v=uvec3(x,x+331u,x+491523u);
  v=(v^(v>>16u))*0x7feb352du;
  v=(v^(v>>15u))*0x846ca68bu;
  return vec3(v^(v>>16u))*(1./4294967296.);
}
mat2 turn(float a){
  float c=cos(a),s=sin(a);
  return mat2(c,s,-s,c);
}
// Interpolate three measured poses along a quadratic through the midpoint.
vec3 bend(vec3 a,vec3 b,vec3 c,float t){
  return mix(a,c,t)+4.*t*(1.-t)*(b-.5*(a+c));
}
void main(){
  int id=gl_InstanceID*${batchSize}+gl_VertexID/4;
  if(id>=activeCount){gl_Position=vec4(3.,3.,3.,1.);return;}
  ivec2 address=ivec2(id%${rowSize},id/${rowSize});
  vec2 identity=texelFetch(source,address,0).xy;
  vec3 r=hash3(uint(id));
  vec3 q=hash3(uint(id)+937583u);
  vec2 local=position.xy;
  float a=aspect;
  float intro=smoothstep(0.,2.5,clockTime);
  float depth=1./(1.4-.79*r.z);
  float time=clockTime*.125;
  vec2 space=((r.xy-.5)*2.66+vec2(.042*sin(q.y*19.+time),.062*cos(q.x*17.+time*.66)))*depth;
  space.x*=a;
  float dustSize=(.0022+.0023*q.z)*depth;
  vec3 pearl=vec3(1.,.974,.93);
  float dustAlpha=id<54000?(.19+.79*q.x)*intro*smoothstep(.72,1.,q.z):0.;
  vec2 centre=space;
  float z=.4-.6*r.z;
  mat2 basis=turn(.78*(q.x-.5)+.22*sin(time+q.y*12.));
  float size=dustSize;
  color=vec4(pearl,dustAlpha);
  paperMix=0.;
  vec4 pose2=texelFetch(poseC,address,0);
  vec4 ink=texelFetch(pigment,address,0);
  vec4 surface=texelFetch(sheet,address,0);
  float age=grow-pose2.w;
  float kind=ink.w;
  float release=kind>5.5?1.1:kind>4.5?2.1:kind<1.5?3.6:4.55;
  release+=1.55*q.x+.46*surface.z;
  float flight=smoothstep(release,9.3+1.45*q.y,depart);
  if(depart<0. && age<=-4.2 && dustAlpha<.003){
    gl_Position=vec4(3.,3.,3.,1.);return;
  }
  if(grow>=0. && age> -4.2 && flight<1.){
    float arrival=smoothstep(-4.2,0.,age);
    vec3 p=pose2.xyz;
    float t=1.;
    vec3 n=axis(address,2),along=axis(address,5);
    if(grow<41. || (kind>4.5 && depart>=0.)){
      vec4 pose0=texelFetch(poseA,address,0);
      vec4 pose1=texelFetch(poseB,address,0);
      float phase=grow;
      if(kind>4.5) phase-=smoothstep(release-1.,release+1.3,depart)*50.;
      t=smoothstep(pose0.w,pose0.w+pose1.w,phase);
      p=bend(pose0.xyz,pose1.xyz,pose2.xyz,t);
      n=bend(axis(address,0),axis(address,1),n,t);
      along=bend(axis(address,3),axis(address,4),along,t);
    }
    n=normalize(n+vec3(.00001));
    along=normalize(along-n*dot(n,along)+vec3(.00001));
    vec3 up=cross(n,along);
    float pulse=0.;
    float floating=0.;
    if(surface.y>=0.){
      vec4 flower=flowers[int(surface.y)];
      float dt=clockTime-flower.w;
      if(dt>=0. && dt<3.4) {
        vec3 radial=p-flower.xyz;
        float wave=dt-.8*length(radial);
        pulse=smoothstep(0.,.36,wave)*(1.-smoothstep(.38,1.54,wave));
        if(kind==3.){
          p+=pulse*(.067*radial+.095*n*surface.z);
          floating=step(.959,q.y)*sin(3.14159*clamp(wave/2.15,0.,1.));
          p+=floating*(n*(.18+.38*r.x)+.16*radial+
             .16*(cos(3.*wave+q.x*6.)*along+sin(wave*4.+r.y*6.)*up));
        }
      }
    }
    vec3 view=(modelViewMatrix*vec4(p,1.)).xyz;
    vec3 clip=(projectionMatrix*vec4(view,1.)).xyz;
    vec2 bounds=abs(clip.xy)-vec2(1.);
    if(arrival==1. && flight==0. && any(greaterThan(bounds,vec2(projectionMatrix[0][0],projectionMatrix[1][1])*surface.x*detail*2.6))){
      gl_Position=vec4(3.,3.,3.,1.);return;
    }
    vec3 vn=mat3(modelViewMatrix)*n;
    vec2 xAxis=(mat3(modelViewMatrix)*along).xy;
    vec2 yAxis=(mat3(modelViewMatrix)*up).xy;
    // Both sides read forwards. Keep a little projected thickness edge-on.
    float zx=(mat3(modelViewMatrix)*along).z;
    float zy=(mat3(modelViewMatrix)*up).z;
    if(vn.z<0.) { xAxis=-xAxis;zx=-zx; }
    if(yAxis.y<0.) {xAxis=-xAxis;yAxis=-yAxis;zx=-zx;zy=-zy;}
    mat2 face=turn(atan(xAxis.y,xAxis.x+.000001));
    mat2 tangent=(.88*mat2(xAxis,yAxis)+.12*face)*turn(.15*(q.x-.5));
    float pitch=surface.x*detail*projectionMatrix[1][1];
    float micro=smoothstep(4.,13.,pitch*pixelHeight*.5);
    float letterSize=pitch*mix(3.14,1.74,micro);
    float diffuse=dot(vn*sign(vn.z),normalize(vec3(-.49,.72,.76)));
    float shade=.77+.36*diffuse+.065*(view.z+20.)/3.+.12*(r.x-.5);
    if(kind==6.) shade+=.2*pow(abs(dot(vn,normalize(vec3(-.3,.65,.85)))),12.);
    vec3 tint=ink.rgb*max(.38,shade);
    if(kind==3.) tint=mix(tint*vec3(.95,1.22,1.13),tint,t);
    tint=mix(tint,vec3(1.,.76,.82),.37*pulse+.55*floating);
    float curve=sin(arrival*3.14159);
    vec2 anchor=vec2(clip.x*a,clip.y);
    float angle=5.4*arrival+6.28*surface.y+1.6*p.x+p.y;
    vec2 swirl=vec2(cos(angle),sin(angle))*(.16+.27*abs(p.x))+.082*sin(17.*r.xy+9.*arrival);
    centre=mix(space,anchor,arrival)+curve*swirl*(1.-.6*arrival);
    // Trim unused space around the monospaced glyph in its atlas cell.
    local*=mix(vec2(1.),vec2(.73,.88),arrival*(1.-smoothstep(0.,.2,flight)));
    clip.z+=dot(local,vec2(zx,zy))*projectionMatrix[2][2]*letterSize/projectionMatrix[1][1];
    z=mix(z,clip.z,arrival)+curve*.075*(q.y-.5);
    basis=basis*(1.-arrival)+tangent*arrival;
    size=mix(dustSize,letterSize,smoothstep(.63,1.,arrival));
    color=vec4(mix(pearl,tint,smoothstep(.62,.99,arrival)),
      mix(dustAlpha,1.,smoothstep(0.,.95,arrival)));
  }
  if(depart>=1.){
    vec2 target;
    vec3 tone;
    float height,opacity;
    celebrate(texelFetch(celebrationTable,address,0),depart-10.8,a,target,tone,height,opacity);
    float spread=sin(3.14159*flight);
    vec2 stream=turn(flight*5.1+surface.z*3.+kind*.94)*vec2(.24+.38*r.z,.12*q.y);
    stream+=.07*sin(r.xy*31.+flight*11.);
    centre=mix(centre,target,flight)+spread*stream;
    basis=basis*(1.-flight)+turn((r.x-.5)*.55)*flight;
    z=mix(z,.16*r.z,flight);
    size=mix(mix(size,dustSize,smoothstep(.0,.2,flight)),height*titleScale,smoothstep(.5,1.,flight));
    color=mix(color,vec4(pearl,.16+.53*q.x),smoothstep(0.,.33,flight));
    color=mix(color,vec4(tone,opacity),smoothstep(.54,1.,flight));
    if(depart>=25.8) {
      float scatter=smoothstep(25.8+r.x*1.55,29.7+q.y*1.3,depart);
      centre=mix(centre,space,scatter)+sin(3.14159*scatter)*turn(scatter*3.9+q.z*5.)*vec2(.2,.13*r.y);
      size=mix(size,dustSize,scatter);
      color=mix(color,vec4(pearl,dustAlpha),scatter);
      if(depart>=31.){
        vec4 reading=texelFetch(landing,address,0);
        float dawn=depart-31.;
        vec3 graphite=vec3(.162,.149,.154);
        vec3 pen=mix(pearl,graphite,smoothstep(.34,.54,daylight));
        if(reading.z>0. && identity.y>=0.){
          float start=1.4+3.2*reading.w+.64*q.x;
          float land=smoothstep(start,start+3.86,dawn);
          centre=mix(space,reading.xy,land)+.13*sin(land*3.14159)*sin(land*6.+r.xy*31.);
          size=mix(dustSize,reading.z,land*land);
          basis=turn((1.-land)*(q.x-.5)*2.);
          color=vec4(pen,mix(dustAlpha,1.,smoothstep(0.,.58,land)));
          paperMix=smoothstep(.4,.85,land);
        }else{
          float drift=smoothstep(q.y,5.2+q.x,dawn);
          centre+=.6*drift*(q.xy-.5);
          color=vec4(pen,dustAlpha*(1.-drift));
        }
      }
    }
  }
  uv=(vec2(mod(identity.x,atlasSide),atlasSide-1.-floor(identity.x/atlasSide))+.5+local)/atlasSide;
  pixelSize=abs(size)*pixelHeight*.5;
  vec2 xy=centre+basis*local*size;
  gl_Position=vec4(xy.x/a,xy.y,z,1.);
  if(color.a<.003) gl_Position=vec4(3.,3.,3.,1.);
}
`

export const fragment = /* glsl */ `
precision highp float;
in vec2 uv;
in vec4 color;
in float paperMix, pixelSize;
uniform sampler2D smallType, bookType;
out vec4 result;
void main() {
  // Integrate the actual font's ink coverage when a letter spans just a few
  // pixels. Clamp the mip level to keep neighbours out of the atlas cell.
  float lod=clamp(log2(96./max(pixelSize,1.)),0.,4.65);
  float mark=textureLod(smallType,uv,min(4.65,lod+.28)).a;
  float normal=mix(smoothstep(.024,.15,mark),mark,smoothstep(8.,20.,pixelSize));
  float alpha=normal;
  if(paperMix>0.) alpha=mix(normal,textureLod(bookType,uv,lod).a,paperMix);
  if(alpha<mix(.36,.03,max(paperMix,smoothstep(9.,19.,pixelSize)))) discard;
  result=vec4(color.rgb,color.a*alpha);
}
`

// This pass never writes colour. Its sole purpose is to stop the type
// on distant surfaces from competing with the one under the lens.
export const occlusionVertex = /* glsl */ `
precision highp float;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform float bias;
in vec3 position;
void main(){
  vec4 eye=modelViewMatrix*vec4(position,1.);
  eye.z-=bias;
  gl_Position=projectionMatrix*eye;
}
`
