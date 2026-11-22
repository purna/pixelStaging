import * as THREE from 'three';

/**
 * Scene Style manager.
 *
 * Ports the post-processing looks from Examples/styles.html into the editor so
 * the same stylised image is used by the viewport, the storyboard report and
 * image exports. Rendering works by drawing the scene into an off-screen target
 * with a depth texture, then running a full-screen shader pass over it.
 */

export const STYLE_MODES = [
    ['Original', 0],
    ['Outline', 1],
    ['Toon', 2],
    ['Sketch', 3],
    ['Crosshatch', 8],
    ['Pencil', 9],
    ['Charcoal', 11],
    ['Blueprint', 10],
    ['Ink', 4],
    ['Manga', 12],
    ['Woodcut', 13],
    ['Sumi', 14],
    ['Pen & Wash', 15],
    ['Doodle', 16],
    ['Colour Pencil', 17],
    ['Crayon', 19],
    ['Marker', 22],
    ['Comic', 18],
    ['Stipple', 20],
    ['Scribble', 21],
    ['Chalkboard', 23],
    ['Pastel', 5],
    ['Paint', 6],
    ['Pixel', 7]
];

export const STYLE_DEFAULTS = {
    enabled: false,
    mode: 0,
    viewport: true,
    capture: true,
    lineWeight: 1.2,
    detail: 1,
    levels: 4,
    brightness: 0,
    grain: 0,
    custom: false,
    paper: '#f5ede0',
    ink: '#14121a'
};

const STORAGE_KEY = 'pixel3d-style-settings';

const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D tC,tD;
uniform vec2 px;
uniform float mode,w,n,f,sc,lv,bias,grain,custom;
uniform vec3 uPaper,uInk;
varying vec2 vUv;

float L(vec3 c){return dot(c,vec3(.299,.587,.114));}
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 S(vec2 u){return texture2D(tC,u).rgb;}
float D(vec2 u){float z=texture2D(tD,u).x*2.-1.;return 2.*n*f/(f+n-z*(f-n));}

float edges(float k){
  vec2 o=px*k;float c=D(vUv);
  float d=abs(D(vUv+vec2(o.x,0.))-D(vUv-vec2(o.x,0.)))+abs(D(vUv+vec2(0.,o.y))-D(vUv-vec2(0.,o.y)));
  float l=abs(L(S(vUv+vec2(o.x,0.)))-L(S(vUv-vec2(o.x,0.))))+abs(L(S(vUv+vec2(0.,o.y)))-L(S(vUv-vec2(0.,o.y))));
  return clamp(smoothstep(.015,.05,d/c)+smoothstep(.2,.5,l)*.6,0.,1.);
}

float edgesAt(vec2 u,float k){
  vec2 o=px*k;float c=D(u);
  float d=abs(D(u+vec2(o.x,0.))-D(u-vec2(o.x,0.)))+abs(D(u+vec2(0.,o.y))-D(u-vec2(0.,o.y)));
  float q=abs(L(S(u+vec2(o.x,0.)))-L(S(u-vec2(o.x,0.))))+abs(L(S(u+vec2(0.,o.y)))-L(S(u-vec2(0.,o.y))));
  return clamp(smoothstep(.015,.05,d/c)+smoothstep(.2,.5,q)*.6,0.,1.);
}

vec3 kuw(){
  vec3 best=vec3(0.);float bv=1e9;
  for(int q=0;q<4;q++){
    float ox=(q==0||q==2)?-3.:0.;float oy=(q<2)?-3.:0.;
    vec3 s=vec3(0.);float s2=0.;
    for(int i=0;i<4;i++)for(int j=0;j<4;j++){
      vec3 c=S(vUv+vec2(ox+float(i),oy+float(j))*px*1.3);
      s+=c;float l=L(c);s2+=l*l;
    }
    s/=16.;float v=s2/16.-L(s)*L(s);
    if(v<bv){bv=v;best=s;}
  }
  return best;
}

void main(){
  vec2 fc=gl_FragCoord.xy/sc;vec3 c=S(vUv);float l=clamp(L(c)+bias,0.,1.);
  float e=edges(w);vec3 col=c;
  vec3 paper=custom>.5?uPaper:vec3(.96,.93,.86);

  if(mode<.5){col=c;}
  else if(mode<1.5){col=mix(c,custom>.5?uInk:vec3(.04),e);}
  else if(mode<2.5){
    float b=floor(l*lv+.5)/lv;
    vec3 t=c*(max(b,.12)/max(l,.02));
    t=mix(vec3(L(t)),t,1.25);
    col=mix(clamp(t,0.,1.),custom>.5?uInk:vec3(.05,.04,.08),e);
  }
  else if(mode<3.5){
    float wob=h(floor(fc/3.))*.6;
    float dark=0.;
    if(l<.8&&fract((fc.x+fc.y+wob)/6.)<.22)dark=.45;
    if(l<.55&&fract((fc.x-fc.y+wob)/6.)<.22)dark=.65;
    if(l<.32&&fract((fc.x+wob)/5.)<.25)dark=.85;
    col=paper*(1.-dark*(.7+.3*h(fc)));
    col=mix(col,vec3(.18,.17,.2),e*.85);
  }
  else if(mode<4.5){
    float t=l+(h(fc*.5)-.5)*.3;
    float e2=edges(w*1.6);
    col=t<.4?vec3(.06,.05,.09):paper;
    col=mix(col,vec3(.06,.05,.09),e2);
  }
  else if(mode<5.5){
    vec3 s=vec3(0.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)s+=S(vUv+vec2(float(i),float(j))*px*2.);
    s/=9.;
    s=mix(vec3(L(s)),s,.6);s=s*.5+.5;
    s+=(h(fc)-.5)*.07;
    col=mix(s,vec3(.55,.5,.6),e*.35);
  }
  else if(mode<6.5){
    vec3 k=kuw();
    k=floor(k*(lv+3.)+.5)/(lv+3.);
    k*=.92+.08*sin(fc.x*.8)*sin(fc.y*.8);
    k=mix(vec3(L(k)),k,1.15);
    col=mix(k,k*.45,e*.7);
  }
  else if(mode<7.5){
    float sz=6.*max(1.,floor(1./(px.x*900.)+.5));
    vec2 u=(floor(fc/sz)+.5)*sz*sc*px;
    vec3 p=S(u);p=floor(p*(lv+1.)+.5)/(lv+1.);
    col=p;
  }
  else if(mode<8.5){
    float d=0.;float a=fc.x+fc.y,b=fc.x-fc.y;
    if(l<.85&&fract(a/5.)<.14)d=1.;
    if(l<.62&&fract(b/5.)<.14)d=1.;
    if(l<.42&&fract(fc.y/4.)<.16)d=1.;
    if(l<.25&&fract(fc.x/4.)<.16)d=1.;
    col=mix(paper,vec3(.1,.09,.12),max(d,e));
  }
  else if(mode<9.5){
    float g=h(fc)*.7+h(floor(fc/2.))*.3;
    float sh=clamp((1.-l)*1.5-.15,0.,1.);
    float gr=sh*(.35+.65*step(g,sh));
    col=paper*(1.-gr*.55);
    col=mix(col,vec3(.3),e*.7*(.6+.4*h(fc*.7)));
  }
  else if(mode<10.5){
    vec2 gp=abs(fract(fc/24.)-.5);
    float grid=step(.47,max(gp.x,gp.y))*.1+step(.485,max(abs(fract(fc/120.)-.5).x,abs(fract(fc/120.)-.5).y))*.1;
    col=vec3(.06,.18,.4)+grid+l*.12;
    col=mix(col,vec3(.88,.95,1.),e);
  }
  else if(mode<11.5){
    vec3 s=vec3(0.);
    for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++)s+=S(vUv+vec2(float(i),float(j))*px*2.);
    float bl=L(s/25.);
    float tone=clamp((1.-bl)*1.5,0.,1.);
    float grain=.45+.55*h(fc*.8);
    col=paper*(1.-tone*grain*.92);
    col=mix(col,vec3(.12),e*.5*(.5+.5*h(fc*.4)));
  }
  else if(mode<12.5){
    vec2 r=mat2(.707,-.707,.707,.707)*fc;
    float dd=length(fract(r/6.)-.5);
    float rad=sqrt(clamp(1.-l,0.,1.))*.62;
    col=mix(vec3(1.),vec3(.05),step(dd,rad));
    col=mix(col,vec3(.05),edges(w*1.5));
  }
  else if(mode<13.5){
    float y=fc.y+sin(fc.x*.05+vUv.y*10.)*3.;
    float ln=step(fract(y/6.),(1.-l)*.9);
    vec3 ink=vec3(.15,.08,.04);
    col=mix(vec3(.93,.84,.66),ink,ln);
    col=mix(col,ink,edges(w*1.8));
  }
  else if(mode<14.5){
    vec3 s=vec3(0.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)s+=S(vUv+vec2(float(i),float(j))*px*3.);
    float t=L(s/9.)+(h(floor(fc/2.))-.5)*.12;
    float wash=t<.3?.25:(t<.55?.55:(t<.8?.82:1.));
    col=vec3(wash)*vec3(1.,.98,.94);
    col=mix(col,vec3(.03),edges(w*2.)*(.6+.4*h(fc*.3)));
  }
  else if(mode<15.5){
    vec3 s=vec3(0.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)s+=S(vUv+vec2(float(i),float(j))*px*2.);
    s/=9.;s=mix(vec3(L(s)),s,.7);s=floor(s*6.+.5)/6.;
    col=mix(paper,s,.75);
    if(l<.4&&fract((fc.x+fc.y)/5.)<.2)col*=.72;
    col=mix(col,vec3(.12,.1,.16),e);
  }
  else if(mode<16.5){
    vec2 wb=vec2(sin(vUv.y*70.+sin(vUv.x*45.)*2.),cos(vUv.x*65.+sin(vUv.y*40.)*2.))*px*3.5;
    float ed=edgesAt(vUv+wb,w*1.4);
    vec3 s=floor(mix(vec3(L(c)),c,1.2)*3.+.5)/3.;
    s=mix(vec3(1.),s,.55);
    col=mix(s,vec3(.1,.1,.15),ed);
  }
  else if(mode<17.5){
    vec3 s=vec3(0.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)s+=S(vUv+vec2(float(i),float(j))*px*3.);
    s/=9.;float ls=L(s);
    float st=fract((fc.x*.9+fc.y*.6+h(floor(fc/9.))*4.)/3.);
    float cov=smoothstep(0.,.5,1.-st)*(.35+.65*h(fc*.9));
    float dens=clamp(.55+(1.-ls)*.6,0.,1.);
    vec3 pc=mix(vec3(ls),s,1.2)*.95;
    col=mix(paper,pc,clamp(cov*dens*1.6,0.,1.));
    col=mix(col,pc*.35,e*.6);
  }
  else if(mode<18.5){
    vec3 t=floor(c*3.+.5)/3.;t=mix(vec3(L(t)),t,1.3);
    vec2 r=mat2(.707,-.707,.707,.707)*fc;
    float dd=length(fract(r/5.)-.5);
    float sh=step(dd,sqrt(clamp(.5-l,0.,.5))*.8);
    t=mix(t,t*.45,sh);
    col=mix(clamp(t,0.,1.),vec3(.04),edges(w*1.6));
  }
  else if(mode<19.5){
    float stk=h(floor(vec2(fc.x*.35+fc.y*.3,fc.y*1.2)))*.6+h(fc*.6)*.4;
    vec3 s=floor(mix(vec3(l),c,1.3)*5.+.5)/5.;
    float cov=smoothstep(.15,.6,stk+.35);
    col=mix(paper,s,cov);
    col=mix(col,s*.4,e*.5*stk);
  }
  else if(mode<20.5){
    vec2 cell=floor(fc/4.);
    vec2 jt=vec2(h(cell),h(cell+7.))*.5+.25;
    float dd=length(fract(fc/4.)-jt);
    float on=step(h(cell+3.),pow(1.-l,1.4)*1.15);
    float ed=step(h(cell+9.),e*.9);
    col=mix(paper,vec3(.08,.07,.1),step(dd,.3)*max(on,ed));
  }
  else if(mode<21.5){
    float p1=(fc.x+fc.y*.6)*.45+sin(fc.y*.22+fc.x*.05)*2.5;
    float p2=(fc.x*.5-fc.y)*.45+sin(fc.x*.2)*2.5;
    float d=1.-l;
    float a=step(abs(sin(p1)),.18+d*.5)*step(.25,d);
    float b=step(abs(sin(p2)),.15+d*.4)*step(.55,d);
    float brk=step(.12,h(floor(fc/7.)));
    col=mix(paper,vec3(.08,.07,.1),max(a*brk*.8,b*brk));
    col=mix(col,vec3(.08,.07,.1),e*brk);
  }
  else if(mode<22.5){
    vec3 s=floor(mix(vec3(L(c)),c,1.5)*4.+.5)/4.;
    s*=.93+.07*sin(fc.x*.7+fc.y*.25);
    float ed=edgesAt(vUv+px*vec2(3.,-2.),w*1.5);
    col=mix(s,vec3(.07,.06,.1),ed);
  }
  else{
    vec3 bd=vec3(.1,.19,.16)+(h(floor(fc/3.))-.5)*.03;
    bd+=(.5+.5*sin(vUv.x*14.+sin(vUv.y*9.)))*.025;
    float hatch=step(fract((fc.x+fc.y)/5.),.2)*step(.5,l)+step(fract((fc.x-fc.y)/5.),.2)*step(.75,l);
    float ch=clamp(max(e*step(.25,h(fc*.8)+.2),hatch*.85),0.,1.);
    col=mix(bd,vec3(.95,.95,.9),ch*(.55+.45*h(fc)));
  }

  bool mono=(mode>2.5&&mode<4.5)||(mode>7.5&&mode<14.5)||(mode>19.5&&mode<21.5);
  if(custom>.5&&mono){float t=clamp((L(col)-.05)/.9,0.,1.);col=mix(uInk,uPaper,t);}
  col*=1.+(h(gl_FragCoord.xy*1.3)-.5)*grain*.35;
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`;

const VERTEX_SHADER = `
varying vec2 vUv;
void main(){
  vUv=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`;

export class StyleManager {
    constructor(app) {
        this.app = app;
        this.settings = { ...STYLE_DEFAULTS };
        this.captureDepth = 0;
        this.rt = null;
        this.attached = false;
        this.originalRender = null;

        this.material = new THREE.ShaderMaterial({
            uniforms: {
                tC: { value: null },
                tD: { value: null },
                px: { value: new THREE.Vector2(1, 1) },
                mode: { value: 0 },
                w: { value: 1.2 },
                n: { value: 0.1 },
                f: { value: 1000 },
                sc: { value: 1 },
                lv: { value: 4 },
                bias: { value: 0 },
                grain: { value: 0 },
                custom: { value: 0 },
                uPaper: { value: new THREE.Color(0xf5ede0) },
                uInk: { value: new THREE.Color(0x14121a) }
            },
            vertexShader: VERTEX_SHADER,
            fragmentShader: FRAGMENT_SHADER,
            depthTest: false,
            depthWrite: false,
            toneMapped: false
        });

        this.quadScene = new THREE.Scene();
        this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));

        this.loadSettings();
    }

    get renderer() {
        return this.app?.renderer || null;
    }

    /** Install the render override. Safe to call more than once. */
    attach() {
        const renderer = this.renderer;
        if (!renderer || this.attached) return;
        this.originalRender = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => this.render(scene, camera);
        this.attached = true;
    }

    loadSettings() {
        let saved = {};
        try {
            saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        } catch (error) {
            console.warn('Could not load style settings:', error);
        }
        this.applySettings({ ...STYLE_DEFAULTS, ...saved }, { save: false });
    }

    saveSettings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
        } catch (error) {
            console.warn('Could not save style settings:', error);
        }
    }

    getSettings() {
        return { ...this.settings };
    }

    applySettings(patch = {}, { save = true } = {}) {
        const next = { ...this.settings, ...patch };
        next.enabled = next.enabled === true;
        next.mode = Number.isFinite(Number(next.mode)) ? Number(next.mode) : 0;
        next.viewport = next.viewport !== false;
        next.capture = next.capture !== false;
        next.lineWeight = Number(next.lineWeight) || STYLE_DEFAULTS.lineWeight;
        next.detail = Number(next.detail) || 1;
        next.levels = Number(next.levels) || 4;
        next.brightness = Number(next.brightness) || 0;
        next.grain = Number(next.grain) || 0;
        next.custom = next.custom === true;
        next.paper = next.paper || STYLE_DEFAULTS.paper;
        next.ink = next.ink || STYLE_DEFAULTS.ink;
        this.settings = next;
        this.syncUniforms();
        if (save) this.saveSettings();
        return this.settings;
    }

    resetSettings() {
        this.applySettings({ ...STYLE_DEFAULTS });
        return this.getSettings();
    }

    beginCapture() {
        this.captureDepth += 1;
    }

    endCapture() {
        this.captureDepth = Math.max(0, this.captureDepth - 1);
    }

    isActive() {
        if (!this.settings.enabled || this.settings.mode === 0) return false;
        if (this.captureDepth > 0) return this.settings.capture;
        return this.settings.viewport;
    }

    syncUniforms() {
        const u = this.material?.uniforms;
        if (!u) return;
        u.mode.value = this.settings.mode;
        u.w.value = this.settings.lineWeight;
        u.sc.value = this.settings.detail;
        u.lv.value = this.settings.levels;
        u.bias.value = this.settings.brightness;
        u.grain.value = this.settings.grain;
        u.custom.value = this.settings.custom ? 1 : 0;
        u.uPaper.value.set(this.settings.paper);
        u.uInk.value.set(this.settings.ink);
    }

    ensureRenderTarget() {
        const renderer = this.renderer;
        if (!renderer) return null;
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        const width = Math.max(1, Math.round(size.x));
        const height = Math.max(1, Math.round(size.y));
        if (this.rt && this.rt.width === width && this.rt.height === height) return this.rt;

        this.disposeRenderTarget();
        this.rt = new THREE.WebGLRenderTarget(width, height, {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            depthBuffer: true,
            stencilBuffer: false
        });
        this.rt.texture.generateMipmaps = false;
        this.rt.depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
        this.material.uniforms.tC.value = this.rt.texture;
        this.material.uniforms.tD.value = this.rt.depthTexture;
        this.material.uniforms.px.value.set(1 / width, 1 / height);
        return this.rt;
    }

    disposeRenderTarget() {
        if (!this.rt) return;
        this.rt.depthTexture?.dispose();
        this.rt.dispose();
        this.rt = null;
    }

    render(scene, camera) {
        const renderer = this.renderer;
        if (!renderer || !this.originalRender) return;
        // Never interfere with renders into an explicit target (PMREM,
        // camera previews, thumbnails) or with the internal post quad.
        if (!this.isActive() || renderer.getRenderTarget() !== null) {
            return this.originalRender(scene, camera);
        }

        const rt = this.ensureRenderTarget();
        if (!rt) return this.originalRender(scene, camera);

        const oldAutoClear = renderer.autoClear;
        const oldViewport = renderer.getViewport(new THREE.Vector4());
        const oldScissor = renderer.getScissor(new THREE.Vector4());
        const oldScissorTest = renderer.getScissorTest();

        try {
            renderer.setRenderTarget(rt);
            if (camera?.isPerspectiveCamera) {
                this.material.uniforms.n.value = camera.near;
                this.material.uniforms.f.value = camera.far;
            } else {
                this.material.uniforms.n.value = 0.1;
                this.material.uniforms.f.value = 1000;
            }
            this.syncUniforms();
            this.originalRender(scene, camera);

            renderer.setRenderTarget(null);
            renderer.autoClear = false;
            this.originalRender(this.quadScene, this.quadCamera);
        } finally {
            renderer.autoClear = oldAutoClear;
            renderer.setViewport(oldViewport);
            renderer.setScissor(oldScissor);
            renderer.setScissorTest(oldScissorTest);
        }
    }
}
