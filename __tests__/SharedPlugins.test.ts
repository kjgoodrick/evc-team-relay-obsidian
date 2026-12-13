import { PluginInstaller, type PluginHost } from '../src/sharedPlugins/Installer';
import { parseDependency, parseSetup, fetchRuntime, resolveRelease, mergeSetups, portableSettings, assetUrl, FILES, type Dependency } from '../src/sharedPlugins/protocol';
import { sha256 } from '../src/updates/releases';
const enc=(s:string)=>new TextEncoder().encode(s).buffer as ArrayBuffer;
const dir='.custom/plugins/timeline-gantt-view',state='.custom/plugins/team-relay-sync/.shared-plugins';
class Storage{
 files=new Map<string,ArrayBuffer>();dirs=new Set<string>();writes:string[]=[];fault?: (p:string)=>void;
 async exists(p:string){return this.files.has(p)||this.dirs.has(p);}async mkdir(p:string){this.dirs.add(p);}
 async readBinary(p:string){const b=this.files.get(p);if(!b)throw Error('missing');return b.slice(0);}async read(p:string){return new TextDecoder().decode(await this.readBinary(p));}
 async writeBinary(p:string,b:ArrayBuffer){this.fault?.(p);this.files.set(p,b.slice(0));this.writes.push(p);}async process(p:string,fn:(v:string)=>string){await this.writeBinary(p,enc(fn(await this.read(p))));}
 async write(p:string,v:string){await this.writeBinary(p,enc(v));}async remove(p:string){this.fault?.(p);this.files.delete(p);}
}
async function fixture(){
 const io=new Storage();const host:PluginHost={enabledPlugins:new Set(),manifests:{},disablePluginAndSave:async id=>{host.enabledPlugins.delete(id);},enablePluginAndSave:async id=>{host.enabledPlugins.add(id);},loadManifests:async()=>{}};
 const bundle={'main.js':enc('new code'),'manifest.json':enc(JSON.stringify({id:'timeline-gantt-view',name:'Time & Line',version:'1.0.1',minAppVersion:'1.10.0',isDesktopOnly:false})),'styles.css':enc('new css')};
 const files={} as Dependency['files'];for(const f of FILES)files[f]={size:bundle[f].byteLength,sha256:await sha256(bundle[f])};
 const p:Dependency={id:'timeline-gantt-view',name:'Time & Line',repository:'kjgoodrick/obsidian-time-and-line-planning',tag:'1.0.1',version:'1.0.1',min_app_version:'1.10.0',desktop_only:false,files,settings:{weekStart:1}};
 const request=jest.fn(async(url:string)=>({status:200,arrayBuffer:bundle[url.split('/').pop() as keyof typeof bundle]}));
 return {io,host,bundle,p,request,installer:new PluginInstaller(io as any,'.custom',state,host)};
}
test('pins GitHub runtime bytes and rejects a replaced asset',async()=>{const f=await fixture();expect(await fetchRuntime(f.p,f.request,()=>true,false)).toEqual(f.bundle);f.bundle['main.js']=enc('tampered');await expect(fetchRuntime(f.p,f.request,()=>true,false)).rejects.toThrow('approved release');});
test('desktop and minimum-version incompatibility block before downloading',async()=>{const f=await fixture();await expect(fetchRuntime({...f.p,desktop_only:true},f.request,()=>true,true)).rejects.toThrow('desktop');await expect(fetchRuntime(f.p,f.request,()=>false,false)).rejects.toThrow('requires');expect(f.request).not.toHaveBeenCalled();});
test.each(['../escape','team-relay-sync','.hidden','some/plugin'])('rejects unsafe plugin ID %s',async id=>{const f=await fixture();expect(()=>parseDependency({...f.p,id})).toThrow();});
test('portable config excludes personal fields and unknown plugins',()=>{for(const settings of [{apiKey:'secret'},{markers:[]},{lockOnMobile:true},{propertyColors:{}},{weekStart:9}])expect(()=>portableSettings('timeline-gantt-view','kjgoodrick/obsidian-time-and-line-planning',settings)).toThrow();expect(()=>portableSettings('other','owner/other',{weekStart:1})).toThrow();expect(portableSettings('other','owner/other',{})).toEqual({});});
test('conflicting connected-share versions/settings and duplicate IDs are rejected',async()=>{const f=await fixture();const setup={revision:1,plugins:[f.p],can_manage:false};expect(mergeSetups([setup,setup])).toHaveLength(1);expect(()=>mergeSetups([setup,{...setup,plugins:[{...f.p,settings:{weekStart:0}}]}])).toThrow('conflicting');expect(()=>parseSetup({...setup,plugins:[f.p,f.p]})).toThrow('Duplicate');});
test('installs and enables a new plugin',async()=>{const f=await fixture();await f.installer.install(f.p,f.bundle,()=>true);expect(f.host.enabledPlugins.has(f.p.id)).toBe(true);expect(JSON.parse(await f.io.read(`${dir}/data.json`))).toEqual({weekStart:1});expect(await f.installer.matches(f.p)).toBe(true);});
test('configuration merges preserve local credentials, markers and device settings',async()=>{const f=await fixture();const local={weekStart:0,apiKey:'LOCAL',markers:[{id:'local'}],lockOnMobile:true};await f.io.write(`${dir}/data.json`,JSON.stringify(local));await f.installer.install(f.p,f.bundle,()=>true);expect(JSON.parse(await f.io.read(`${dir}/data.json`))).toEqual({...local,weekStart:1});expect(f.io.writes.filter(p=>!p.startsWith(dir)&&!p.startsWith(state))).toEqual([]);});
test('unload saves personal settings before shared keys are merged',async()=>{const f=await fixture();await f.io.write(`${dir}/data.json`,JSON.stringify({apiKey:'old'}));f.host.disablePluginAndSave=async()=>{await f.io.write(`${dir}/data.json`,JSON.stringify({apiKey:'new',markers:['saved']}));};await f.installer.install(f.p,f.bundle,()=>true);expect(JSON.parse(await f.io.read(`${dir}/data.json`))).toEqual({apiKey:'new',markers:['saved'],weekStart:1});});
test('failed writes restore original code and settings',async()=>{const f=await fixture();for(const name of FILES)await f.io.write(`${dir}/${name}`,name==='manifest.json'?JSON.stringify({id:f.p.id,version:'0.9.0'}):'old');await f.io.write(`${dir}/data.json`,'{"personal":"keep"}');let failed=false;f.io.fault=p=>{if(p===`${dir}/styles.css`&&!failed){failed=true;throw Error('disk');}};await expect(f.installer.install(f.p,f.bundle,()=>true)).rejects.toThrow('disk');expect(await f.io.read(`${dir}/main.js`)).toBe('old');expect(await f.io.read(`${dir}/data.json`)).toBe('{"personal":"keep"}');});
test('interrupted first installation recovers without deleting user settings',async()=>{const f=await fixture();await f.io.write(`${dir}/data.json`,'{"personal":"keep"}');let failed=false;f.io.fault=p=>{if(p===`${dir}/styles.css`)failed=true;if(failed)throw Error('offline disk');};await expect(f.installer.install(f.p,f.bundle,()=>true)).rejects.toThrow('interrupted');f.io.fault=undefined;await f.installer.recover();expect(await f.io.exists(`${dir}/main.js`)).toBe(false);expect(await f.io.read(`${dir}/data.json`)).toBe('{"personal":"keep"}');});
test('disconnected shares cannot write any files',async()=>{const f=await fixture();await expect(f.installer.install(f.p,f.bundle,()=>false)).rejects.toThrow('changed');expect(f.io.writes).toEqual([]);});
test('v-prefixed tags preserve manifest versions',async()=>{const f=await fixture();const tag='v1.0.1';const release={tag_name:tag,published_at:'2026-11-09',draft:false,assets:FILES.map(name=>({name,state:'uploaded',size:f.bundle[name].byteLength,browser_download_url:assetUrl({...f.p,tag},name)}))};const req=async(url:string)=>url.includes('api.github.com')?{status:200,arrayBuffer:enc(JSON.stringify(release))}:f.request(url);const p=await resolveRelease(f.p.repository,tag,req);expect(p.version).toBe('1.0.1');expect(p.tag).toBe(tag);expect(p.settings).toEqual({});});

jest.mock('obsidian',()=>({...jest.requireActual('obsidian'),Component:class {register(){} registerInterval(){}},requireApiVersion:()=>true}));
jest.mock('../src/ui/openPermissionEditor',()=>({permissionEditorBinding:jest.fn()}));
import { SharedPluginSync } from '../src/sharedPlugins/SharedPluginSync';
import { permissionEditorBinding } from '../src/ui/openPermissionEditor';
async function coordinator(){
 const f=await fixture();let setup={revision:1,plugins:[f.p],can_manage:false};let alive=true;
 const client={sharedPluginSetup:jest.fn(async()=>setup)};
 (permissionEditorBinding as jest.Mock).mockImplementation(()=>({legacyClient:client,current:()=>alive,dispose:()=>{}}));
 const folder={entityGuid:'share',path:'Shared',config:{onpremServerId:'server'}};
 const plugin:any={manifest:{id:'team-relay-sync',dir:'.custom/plugins/team-relay-sync'},app:{vault:{adapter:f.io,configDir:'.custom'},plugins:f.host},shareRegistry:{toArray:()=>[folder]},authSession:{getMultiServerAuthManager:()=>({getUserForServer:()=>({id:'member'})})},relayOnPremSettings:{readValue:()=>({servers:[{id:'server',controlPlaneUrl:'https://relay.test'}]})}};
 const sync=new SharedPluginSync(plugin);(sync as any).request=f.request;
 return {...f,client,sync,scope:{serverId:'server',id:'share',name:'Shared'},getSetup:()=>setup,change:(p:Dependency)=>{setup={...setup,revision:setup.revision+1,plugins:[p]};},revoke:()=>{alive=false;}};
}
test('automatic application requires prior approval and rejects a newly introduced repository',async()=>{const f=await coordinator();await expect(f.sync.apply(f.scope,f.getSetup(),true,true)).rejects.toThrow('approval');expect(f.io.writes).toEqual([]);await f.sync.apply(f.scope,f.getSetup(),true);expect(f.sync.automatic(f.scope)).toBe(true);f.change({...f.p,settings:{weekStart:0}});await f.sync.apply(f.scope,f.getSetup(),true,true);expect(JSON.parse(await f.io.read(`${dir}/data.json`)).weekStart).toBe(0);f.change({...f.p,repository:'different/source',settings:{}});await expect(f.sync.apply(f.scope,f.getSetup(),true,true)).rejects.toThrow('approval');});
test('owner revision changed since review prevents downloading or writing',async()=>{const f=await coordinator();const reviewed=f.getSetup();f.change({...f.p,settings:{weekStart:0}});await expect(f.sync.apply(f.scope,reviewed,true)).rejects.toThrow('changed');expect(f.request).not.toHaveBeenCalled();expect(f.io.writes).toEqual([]);});
test('account switch during download prevents runtime installation',async()=>{const f=await coordinator();(f.sync as any).request=async(url:string)=>{const r=await f.request(url);f.revoke();return r;};await expect(f.sync.apply(f.scope,f.getSetup(),true)).rejects.toThrow('changed');expect(await f.io.exists(`${dir}/main.js`)).toBe(false);});
test('turning off automatic sync prevents further unattended updates',async()=>{const f=await coordinator();await f.sync.apply(f.scope,f.getSetup(),true);await f.sync.stopAutomatic(f.scope);expect(f.sync.automatic(f.scope)).toBe(false);f.change({...f.p,settings:{weekStart:0}});await expect(f.sync.apply(f.scope,f.getSetup(),true,true)).rejects.toThrow('approval');});

test('deferred startup after plugin unload does not recover or install files',async()=>{const f=await coordinator();f.sync.onunload();const recover=jest.spyOn((f.sync as any).installer,'recover');await (f.sync as any).start();expect(recover).not.toHaveBeenCalled();expect(f.io.writes).toEqual([]);});

test("GitHub repository capitalization can differ from the catalog, but tag, host, source and file must match", async () => {
    const f = await fixture();
    const release = {
        tag_name: f.p.tag, published_at: "2026-11-09", draft: false,
        assets: FILES.map(name => ({
            name, state: "uploaded", size: f.bundle[name].byteLength,
            browser_download_url: assetUrl({...f.p, repository: f.p.repository.toUpperCase()}, name)
        }))
    };
    const req = async (url: string) => url.includes("api.github.com")
        ? {status: 200, arrayBuffer: enc(JSON.stringify(release))} : f.request(url);
    const resolve = () => resolveRelease(f.p.repository, f.p.tag, req);
    await expect(resolve()).resolves.toMatchObject({repository: f.p.repository, files: f.p.files});
    const original = release.assets[0].browser_download_url;
    for (const url of [original.replace("github.com/", "github.com.example/"), original.replace("KJGOODRICK", "elsewhere"), original.replace("main.js", "MAIN.js"), original.replace(f.p.tag, "different")]) {
        release.assets[0].browser_download_url = url;
        await expect(resolve()).rejects.toThrow(/source/);
    }
});

test("a local source map marker is recognized without accepting changed code, extra suffixes or changed downloads", async () => {
    const f = await fixture();
    f.p.settings = {};
    f.host.enabledPlugins.add(f.p.id);
    for (const name of FILES) f.io.files.set(`${dir}/${name}`, f.bundle[name]);
    const marker = "\n/* nosourcemap */";
    f.io.files.set(`${dir}/main.js`, enc("new code" + marker));
    expect(await f.installer.matches(f.p)).toBe(true);
    for (const change of ["other js" + marker, "new code" + marker + " ", "new code" + marker + "extra()"]) {
        f.io.files.set(`${dir}/main.js`, enc(change));
        expect(await f.installer.matches(f.p)).toBe(false);
    }
    f.bundle["main.js"] = enc("new code" + marker);
    await expect(fetchRuntime(f.p, f.request, () => true, false)).rejects.toThrow(/does not match/);
});
