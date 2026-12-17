// Keep the vendored Three.js modules local even when opened from a file URL.
const decode64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function startViewer(canvas){
  const urls={};
  for(const [key,packed] of Object.entries(ENGINE)){
    const stream=new Blob([decode64(packed)]).stream().pipeThrough(new DecompressionStream('gzip'));
    const src=(await new Response(stream).text()).replace(/"module:([^"]+)"/g,(_,name)=>JSON.stringify(urls[name]));
    urls[key]=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
  }
  const T=await import(urls['vendor/three/three.module.js']);
  const {GLTFLoader}=await import(urls['vendor/three/addons/loaders/GLTFLoader.js']);
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,500);
  const light=new T.DirectionalLight(0xfff4e3,2.05);
  light.castShadow=true;
  light.shadow.mapSize.set(2048,2048);
  light.shadow.normalBias=.009;
  light.shadow.bias=-.00015;
  light.shadow.radius=4;
  const scene=new T.Scene();
  scene.add(light,light.target,new T.HemisphereLight(0xfffefa,0xb9caca,1.9));
  const fill=new T.DirectionalLight(0xcde3ff,.6);
  fill.position.set(-1,2,-2);
  scene.add(fill);
  let root,box,serial=0,baseWidth=1;
  const loader=new GLTFLoader();
  function clear(){
    if(!root)return;
    scene.remove(root);
    root.traverse(o=>{
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.dispose();
    });
  }
  function draw(view){
    if(!root||canvas.hidden)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    renderer.setSize(w,h,false);
    const {angle,tilt,zoom,x,y}=view;
    const target=box.getCenter(new T.Vector3());
    const size=box.getSize(new T.Vector3());
    const sin=Math.abs(Math.sin(angle)),cos=Math.abs(Math.cos(angle));
    const width=cos*size.x+sin*size.z;
    const height=(sin*size.x+cos*size.z)*Math.sin(tilt)+size.y*Math.cos(tilt);
    baseWidth=Math.max(width*1.17,height*w/h*1.14)/zoom;
    camera.position.copy(target).add(new T.Vector3(Math.sin(angle)*Math.cos(tilt),Math.sin(tilt),Math.cos(angle)*Math.cos(tilt)).multiplyScalar(100));
    camera.lookAt(target);
    const scale=baseWidth/w;
    camera.left=(-w/2-x)*scale;camera.right=(w/2-x)*scale;
    camera.top=(h/2+y)*scale;camera.bottom=(-h/2+y)*scale;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  function floor(room,tone,y){
    const shape=new T.Shape();
    const line=(path,points)=>points.forEach(([x,z],i)=>path[i?'lineTo':'moveTo'](x/1000,z/1000));
    line(shape,room.polygon_mm.exterior);
    for(const hole of room.polygon_mm.holes){const path=new T.Path();line(path,hole);shape.holes.push(path)}
    const mesh=new T.Mesh(new T.ExtrudeGeometry(shape,{depth:.095,bevelEnabled:false}),new T.MeshStandardMaterial({color:tone,roughness:1}));
    mesh.rotation.x=-Math.PI/2;mesh.position.y=y;mesh.receiveShadow=true;
    root.add(mesh);
  }
  async function load(option,view,highlight=[]){
    const id=++serial;
    const gltf=await loader.parseAsync(decode64(option.glb).buffer,'');
    if(id!==serial)return;
    clear();
    root=gltf.scene;
    const m=option.model;
    const posts=new Set(m.columns.map(c=>c.id));
    for(const obj of root.children){
      if(!obj.isMesh)continue;
      const key=obj.userData.name||obj.name;
      const tone=highlight.includes(key)?0xff9a3c:posts.has(key)?0xd48647:0xe0e8e6;
      obj.material.dispose();
      obj.material=new T.MeshStandardMaterial({color:tone,roughness:.95,flatShading:true});
      obj.castShadow=obj.receiveShadow=true;
      obj.add(new T.LineSegments(new T.EdgesGeometry(obj.geometry,25),
        new T.LineBasicMaterial({color:0x233e45,transparent:true,opacity:.34})));
    }
    box=new T.Box3().setFromObject(root);
    const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
    const span=Math.max(size.x,size.z);
    light.position.copy(center).add(new T.Vector3(-.42,1,.56).multiplyScalar(span*2));
    light.target.position.copy(center);
    Object.assign(light.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:.1,far:span*5});
    light.shadow.camera.updateProjectionMatrix();
    const ground=new T.Mesh(new T.PlaneGeometry(span*4,span*4),new T.ShadowMaterial({opacity:.14}));
    ground.rotation.x=-Math.PI/2;ground.position.set(center.x,-.12,center.z);ground.receiveShadow=true;
    root.add(ground);
    for(const [i,r] of m.rooms.entries())floor(r,[0xe0d2bb,0xe3d9c7,0xd8cbb6][i%3],-.095);
    // Opening nodes in the GLB are empty transforms. Colour inserts are display-only.
    for(const o of m.openings){
      const wall=m.walls.find(w=>w.id===o.wall_id);
      const [dx,dz]=wall.end.map((p,i)=>p-wall.start[i]);
      const angle=Math.atan2(dz,dx);
      const x=(wall.start[0]+Math.cos(angle)*o.offset_mm)/1000;
      const z=-(wall.start[1]+Math.sin(angle)*o.offset_mm)/1000;
      const height=(o.head_mm-o.sill_mm)/1000,win=o.kind==='window';
      const tone=highlight.includes(o.id)?0xff942e:win?0x508aba:0x008977;
      const panel=new T.Mesh(new T.BoxGeometry(o.width_mm/1000,height,.042),
        new T.MeshStandardMaterial({color:tone,roughness:.65,transparent:true,opacity:win?.56:.8}));
      panel.position.set(x,o.sill_mm/1000+height/2,z);
      panel.rotation.y=angle;
      root.add(panel);
      // Keep opening locations readable when the lintel obscures the leaf.
      const cap=new T.Mesh(new T.BoxGeometry(o.width_mm/1000,.012,wall.thickness_mm/1000+.005),
        new T.MeshBasicMaterial({color:tone}));
      cap.position.set(x,wall.height_mm/1000+.008,z);cap.rotation.y=angle;root.add(cap);
    }
    scene.add(root);
    draw(view);
  }
  return {draw,load};
}
