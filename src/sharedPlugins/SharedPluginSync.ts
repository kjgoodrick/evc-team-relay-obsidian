import { Component, Modal, Notice, Platform, Setting, normalizePath, requestUrl, requireApiVersion } from 'obsidian';
import type TeamRelayPlugin from '../main';
import { permissionEditorBinding } from '../ui/openPermissionEditor';
import { PluginInstaller, installedAssetMatches, type PluginHost } from './Installer';
import { FILES, fetchRuntime, mergeSetups, portableSettings, resolveRelease, type Dependency, type FetchAsset, type Setup } from './protocol';
export type Scope = {
    serverId: string;
    id: string;
    name: string;
};
type Approval = {
    automatic: boolean;
    repositories: Record<string, string>;
    revision: number;
};
const portableKeys = ['weekStart', 'dependencyProperty', 'lockedProperty', 'showBarProperties', 'barPropertyMinWidth'];
export class SharedPluginSync extends Component {
    private counts = new Map<string, number>();
    private approvals: Record<string, Approval> = {};
    private busy = false;
    private polling = false;
    private stopped = false;
    private notified = new Set<string>();
    private root: string;
    private installer: PluginInstaller;
    readonly host: PluginHost;
    readonly request: FetchAsset = async (url) => { let timer: ReturnType<typeof setTimeout> | undefined; try {
        const r = await Promise.race([requestUrl({ url, throw: false }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Plugin download timed out; try again.')), 30000); })]);
        return { status: r.status, arrayBuffer: r.arrayBuffer };
    }
    finally {
        clearTimeout(timer);
    } };
    constructor(readonly plugin: TeamRelayPlugin) { super(); this.root = normalizePath(`${plugin.manifest.dir || `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`}/.shared-plugins`); this.host = (plugin.app as unknown as {
        plugins: PluginHost;
    }).plugins; this.installer = new PluginInstaller(plugin.app.vault.adapter, plugin.app.vault.configDir, this.root, this.host); }
    onload() { this.register(this.plugin.shareRegistry.on(() => { void this.poll(); })); this.registerInterval(window.setInterval(() => { void this.poll(); }, 5 * 60000)); this.plugin.app.workspace.onLayoutReady(() => { void this.start(); }); }
    onunload() { this.stopped = true; }
    private async start() { if (this.stopped) return; try {
        if (!this.host?.loadManifests || !this.host.enablePluginAndSave || !this.host.disablePluginAndSave)
            throw Error('Shared plugin installation is unavailable in this Obsidian version.');
        if (await this.plugin.app.vault.adapter.exists(`${this.root}/approvals.json`))
            this.approvals = JSON.parse(await this.plugin.app.vault.adapter.read(`${this.root}/approvals.json`));
        if (this.stopped) return;
        await this.installer.recover();
        await this.poll();
    }
    catch (e) {
        new Notice(`Shared plugin setup: ${this.error(e)}`);
    } }
    scopes(): Scope[] { return this.plugin.shareRegistry.toArray().filter(f => f.config.onpremServerId && !f.isTornDown).map(f => ({ serverId: f.config.onpremServerId!, id: f.entityGuid, name: f.path || 'Vault' })); }
    private key(s: Scope) { const auth = this.plugin.authSession.getMultiServerAuthManager(); const user = auth?.getUserForServer(s.serverId) || this.plugin.authSession.getAuthProvider()?.getCurrentUser(); const url = this.plugin.relayOnPremSettings.readValue().servers.find(v => v.id === s.serverId)?.controlPlaneUrl; return JSON.stringify([s.serverId, url, s.id, user?.id]); }
    private connected(s: Scope) { return this.scopes().some(v => v.id === s.id && v.serverId === s.serverId); }
    changes(s: Scope) { return this.counts.get(this.key(s)); }
    async inspect(s: Scope, setup: Setup) {
        const key = this.key(s);
        const result = new Map<string, string>();
        for (const p of setup.plugins) {
            let status: string;
            if (Platform.isMobile && p.desktop_only || !requireApiVersion(p.min_app_version)) status = "Not Compatible";
            else if (!this.host.manifests[p.id]) status = "Missing";
            else if (!this.host.enabledPlugins.has(p.id)) status = "Disabled";
            else if (this.host.manifests[p.id].version !== p.version) status = "Version Differs";
            else {
                try { status = await this.installer.matches(p) ? "Up to Date" : "Files or Settings Differ"; }
                catch { status = "Check Failed"; }
            }
            result.set(p.id, status);
        }
        if (!this.stopped && this.key(s) === key && this.connected(s)) this.counts.set(key,[...result.values()].filter(v=>v!=="Up to Date").length);
        return result;
    }
    mount(el: HTMLElement, scope: Scope) {
        const panel = new SetupPanel(this, el, scope);
        panel.onOpen();
        return () => panel.onClose();
    }
    async read(s: Scope) { const b = permissionEditorBinding(this.plugin, s.serverId, s.id); if (!b)
        throw Error('Sign in to this share’s server first.'); try {
        const result = await b.legacyClient.sharedPluginSetup(s.id);
        if (!b.current())
            throw Error('Share account changed');
        return result;
    }
    finally {
        b.dispose();
    } }
    async publish(s: Scope, setup: Setup, plugins: Dependency[]) { const b = permissionEditorBinding(this.plugin, s.serverId, s.id); if (!b)
        throw Error('Sign in first'); try {
        const result = await b.legacyClient.sharedPluginSetup(s.id, { expected_revision: setup.revision, plugins });
        if (!b.current())
            throw Error('Share account changed');
        return result;
    }
    finally {
        b.dispose();
    } }
    automatic(s: Scope) { return this.approvals[this.key(s)]?.automatic === true; }
    private async save() { const io = this.plugin.app.vault.adapter; if (!await io.exists(this.root))
        await io.mkdir(this.root); const path = `${this.root}/approvals.json`, text = JSON.stringify(this.approvals); if (await io.exists(path))
        await io.process(path, () => text);
    else
        await io.write(path, text); }
    async stopAutomatic(s: Scope) { const a = this.approvals[this.key(s)]; if (a) {
        const previous = a.automatic;
        a.automatic = false;
        try {
            await this.save();
        }
        catch (e) {
            a.automatic = previous;
            throw e;
        }
    } }
    async apply(s: Scope, expected: Setup, automatic: boolean, fromPoll = false) {
        if (this.busy)
            throw Error('Another shared plugin operation is running');
        if (!this.connected(s))
            throw Error('Connect this share to a local folder first.');
        this.busy = true;
        const b = permissionEditorBinding(this.plugin, s.serverId, s.id), key = this.key(s);
        const current = () => !this.stopped && !!b?.current() && this.key(s) === key && this.connected(s);
        try {
            if (!b || !current())
                throw Error('Share account changed');
            await this.installer.recover();
            const actual = await b.legacyClient.sharedPluginSetup(s.id);
            if (actual.revision !== expected.revision || JSON.stringify(actual.plugins) !== JSON.stringify(expected.plugins))
                throw Error('Shared setup changed. Review the latest revision.');
            const otherScopes = this.scopes().filter(v => v.id !== s.id || v.serverId !== s.serverId);
            // An unavailable other share must not silently lose its required version.
            mergeSetups([actual, ...await Promise.all(otherScopes.map(v => this.read(v)))]);
            const approved = this.approvals[key];
            if (fromPoll && (!approved?.automatic || actual.plugins.some(p => approved.repositories[p.id] !== p.repository)))
                throw Error('New plugin sources need approval.');
            const downloads = [];
            for (const p of actual.plugins) {
                if (!await this.installer.matches(p))
                    downloads.push({ p, files: await fetchRuntime(p, this.request, requireApiVersion, Platform.isMobile) });
            }
            if (!current())
                throw Error('Share account changed');
            const fresh = await b.legacyClient.sharedPluginSetup(s.id);
            if (fresh.revision !== actual.revision)
                throw Error('Setup changed while downloading; review again.');
            for (const { p, files } of downloads) {
                if (!current())
                    throw Error('Share disconnected');
                await this.installer.install(p, files, current);
            }
            if (!current())
                throw Error('Share account changed');
            this.approvals[key] = { automatic, repositories: Object.fromEntries(actual.plugins.map(p => [p.id, p.repository])), revision: actual.revision };
            await this.save();
            await this.inspect(s, actual);
            if (!fromPoll || downloads.length)
                new Notice(`Shared plugins ready for ${s.name}${downloads.length ? `. Applied ${downloads.length} plugin update(s).` : '.'}`);
        }
        finally {
            b?.dispose();
            this.busy = false;
        }
    }
    private async poll() {
        if (this.stopped || this.busy || this.polling)
            return;
        this.polling = true;
        try {
            for (const scope of this.scopes()) {
                try {
                    const setup = await this.read(scope), key = this.key(scope), approval = this.approvals[key];
                    await this.inspect(scope, setup);
                    if (!setup.plugins.length || approval?.revision === setup.revision)
                        continue;
                    if (approval?.automatic && setup.plugins.every(p => approval.repositories[p.id] === p.repository)) {
                        await this.apply(scope, setup, true, true);
                    }
                    else if (!this.notified.has(key + setup.revision)) {
                        this.notified.add(key + setup.revision);
                        const fragment = document.createDocumentFragment();
                        fragment.append(`Shared plugins are available for ${scope.name}. `);
                        const button = document.createElement('button');
                        button.textContent = 'Review Setup';
                        button.onclick = () => this.open(scope);
                        fragment.append(button);
                        new Notice(fragment, 15000);
                    }
                }
                catch (e) {
                    this.counts.delete(this.key(scope));
                    const key = this.key(scope) + this.error(e);
                    if (!this.notified.has(key)) {
                        this.notified.add(key);
                        new Notice(`Shared plugins: ${this.error(e)}`);
                    }
                }
            }
        }
        finally {
            this.polling = false;
        }
    }
    error(e: unknown) { return e instanceof Error ? e.message : 'Setup could not be completed'; }
    open(scope?: Scope) { new SetupModal(this, scope).open(); }
    async installedDependencies(only?: string): Promise<{
        plugins: Dependency[];
        missing: string[];
    }> {
        const response = await this.request('https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugins.json');
        if (response.status !== 200 || response.arrayBuffer.byteLength > 4000000)
            throw Error('Cannot read the community plugin catalog');
        const catalog = JSON.parse(new TextDecoder().decode(response.arrayBuffer)) as {
            id: string;
            repo: string;
        }[];
        const plugins: Dependency[] = [], missing: string[] = [];
        for (const id of this.host.enabledPlugins) {
            if (id === 'team-relay-sync' || (only && id !== only))
                continue;
            const repository = id === 'timeline-gantt-view' ? 'kjgoodrick/obsidian-time-and-line-planning' : catalog.find(p => p.id === id)?.repo;
            const version = this.host.manifests[id]?.version;
            if (!repository || !version) {
                missing.push(id);
                continue;
            }
            try {
                let p: Dependency;
                try {
                    p = await resolveRelease(repository, version, this.request);
                }
                catch {
                    p = await resolveRelease(repository, 'v' + version, this.request);
                }
                if (p.id !== id || p.version !== version)
                    throw Error('Version mismatch');
                for (const file of FILES) {
                    const path = `${this.plugin.app.vault.configDir}/plugins/${id}/${file}`;
                    const bytes = await this.plugin.app.vault.adapter.exists(path) ? await this.plugin.app.vault.adapter.readBinary(path) : new ArrayBuffer(0);
                    if (!await installedAssetMatches(file, bytes, p.files[file])) throw Error('Installed files differ from the public release; choose the source explicitly.');
                }
                plugins.push(p);
            }
            catch {
                missing.push(id);
            }
        }
        return { plugins, missing };
    }
    async captureSettings(p: Dependency) { const path = `${this.plugin.app.vault.configDir}/plugins/${p.id}/data.json`; const stored = await this.plugin.app.vault.adapter.exists(path) ? JSON.parse(await this.plugin.app.vault.adapter.read(path)) : {}; const value = { weekStart: 1, dependencyProperty: 'blocked-by', lockedProperty: 'locked', showBarProperties: true, barPropertyMinWidth: 80, ...stored }; return portableSettings(p.id, p.repository, Object.fromEntries(portableKeys.filter(k => k in value).map(k => [k, value[k]]))); }
}
class SetupModal extends Modal {
    private panel:SetupPanel;
    constructor(sync:SharedPluginSync,scope?:Scope) {
        super(sync.plugin.app);
        this.panel=new SetupPanel(sync,this.contentEl,scope);
    }
    onOpen(){ this.setTitle("Shared Plugins"); this.panel.onOpen(); }
    onClose(){this.panel.onClose();}
}

class SetupPanel {
    private editing = false;
    private states = new Map<string,string>();
    private automatic = false;
    private guard?: ReturnType<typeof permissionEditorBinding>;
    private stop: (()=>void)[] = [];
    private setup?: Setup;
    private draft: Dependency[] = [];
    private pending = false;
    private closed = false;
    private message = '';
    private repository = '';
    private tag = '';
    constructor(private sync: SharedPluginSync, private contentEl:HTMLElement, private selectedScope?: Scope) {}
    onOpen() { void this.reload(); }
    onClose() { this.closed = true; this.guard?.dispose(); for(const off of this.stop.splice(0))off(); this.contentEl.empty(); }
    private async action(fn: () => Promise<void>) { if (this.pending || this.closed || this.guard && !this.guard.current())
        return; this.pending = true; this.render(); try {
        await fn();
    }
    catch (e) {
        this.message = this.sync.error(e);
    }
    finally {
        this.pending = false;
        if (!this.closed)
            this.render();
    } }
    private async reload() {
        const scope = this.selectedScope;
        if (!scope) { this.render(); return; }
        if (!this.guard) {
            this.guard = permissionEditorBinding(this.sync.plugin,scope.serverId,scope.id);
            if (!this.guard) { this.contentEl.setText("Sign in to review this setup."); return; }
            const check=()=>{ if(!this.guard?.current()) this.onClose(); };
            this.stop.push(this.sync.plugin.authSession.on(check), this.sync.plugin.relayOnPremSettings.on(check));
        }
        await this.action(async () => {
            const setup = await this.sync.read(scope);
            if (!this.guard?.current() || this.closed) return;
            this.setup = setup;
            this.states = await this.sync.inspect(scope,setup);
            this.automatic = this.sync.automatic(scope);
            this.copyPublished();
            this.message = '';
        });
    }
    private copyPublished() {
        this.draft = this.setup!.plugins.map(p => ({ ...p, settings: { ...p.settings } }));
    }
    private stage(p:Dependency) {
        const old=this.draft.find(d=>d.id===p.id);
        if (old?.repository===p.repository) p.settings={...old.settings};
        this.draft=[...this.draft.filter(d=>d.id!==p.id),p];
        this.message="Review your changes before publishing.";
    }
    private render() {
        if (this.closed || this.guard && !this.guard.current()) return;
        const el=this.contentEl, scope=this.selectedScope, setup=this.setup;
        el.empty();
        if(!scope){
            for(const s of this.sync.scopes()) new Setting(el).setName(s.name).addButton(b=>b.setButtonText("Review Setup").onClick(()=>{this.selectedScope=s;void this.reload();}));
            if(!this.sync.scopes().length) el.createDiv({text:"Connect a share in Relay settings first."});
            return;
        }
        if(this.message || this.pending) el.createDiv({text:this.pending?"Checking Setup…":this.message,attr:{role:"status"}});
        if(!setup){
            if(!this.pending)new Setting(el).addButton(b=>b.setButtonText("Retry").onClick(()=>this.reload()));
            return;
        }
        const dirty=JSON.stringify(this.draft)!==JSON.stringify(setup.plugins);
        const bar=new Setting(el).setName(this.editing?"Vault Requirements":"This Device")
            .setDesc(scope.name+" · Revision "+setup.revision);
        if(setup.can_manage)bar.addButton(b=>b.setButtonText(this.editing?"This Device":"Manage Requirements").setDisabled(this.pending||dirty).onClick(()=>{
            this.editing=!this.editing; this.message=""; this.render();
        }));
        if(this.editing) {this.renderOwner(el,scope,setup,dirty);return;}
        for(const p of setup.plugins){
            const status=this.states.get(p.id)??"Checking";
            const local=this.sync.host.manifests[p.id]?.version;
            const row=el.createDiv({cls:"relay-ui-plugin"});
            const top=row.createDiv({cls:"relay-ui-member"});
            top.createEl("strong",{text:p.name});
            top.createSpan({text:status,cls:status==="Up to Date"?"relay-ui-granted":"relay-ui-warn"});
            row.createDiv({text:"Installed · "+(local??"None")+"    /    Required · "+p.version});
            const link=row.createEl("a",{text:p.repository,href:"https://github.com/"+p.repository+"/releases/tag/"+encodeURIComponent(p.tag)});
            link.setAttribute("target","_blank");link.setAttribute("rel","noopener");
            if(Object.keys(p.settings).length)row.createDiv({cls:"relay-ui-caption",text:"Shared settings · "+Object.keys(p.settings).join(", ")});
        }
        const extras=[...this.sync.host.enabledPlugins].filter(id=>id!=="team-relay-sync"&&!setup.plugins.some(p=>p.id===id));
        if(extras.length)el.createDiv({cls:"relay-ui-caption",text:"Outside the vault requirements · "+extras.map(id=>this.sync.host.manifests[id]?.name??id).join(", ")});
        if(!setup.plugins.length)el.createDiv({text:"No plugins required."});
        else {
            new Setting(el).setName("Keep in Sync").setDesc("Plugins run code on this device. Automatic updates can install newer or older versions and shared settings from these sources. New plugins or sources require approval.")
                .addToggle(t=>t.setValue(this.automatic).setDisabled(this.pending).onChange(enabled=>{this.automatic=enabled;this.render();}));
            const incompatible=[...this.states.values()].includes("Not Compatible");
            new Setting(el).setDesc(this.automatic?"Apply now and follow future changes.":"Apply once. Future changes need your review.")
                .addButton(b=>b.setButtonText("Apply Vault Configuration").setCta().setDisabled(this.pending || incompatible)
                    .onClick(()=>this.action(async()=>{
                        await this.sync.apply(scope,setup,this.automatic);
                        this.states=await this.sync.inspect(scope,setup);
                        this.message="Vault configuration applied.";
                    })));
        }
        if(this.sync.automatic(scope))new Setting(el).setName("Automatic Updates Enabled")
            .addButton(b=>b.setButtonText("Stop Automatic Updates").setDisabled(this.pending).onClick(()=>this.action(async()=>{
                await this.sync.stopAutomatic(scope); this.automatic=false;this.message="Automatic updates stopped.";
            })));
        new Setting(el).addButton(b=>b.setButtonText("Check Again").setDisabled(this.pending).onClick(()=>this.reload()));
    }
    private renderOwner(el:HTMLElement, scope:Scope, setup:Setup, dirty:boolean) {
        el.createDiv({cls:"relay-ui-caption",text:"Publish requirements for everyone in this share. Removing a requirement leaves installed copies in place."});
        for(const p of this.draft) {
            const row=new Setting(el).setName(p.name+" · "+p.version).setDesc(p.repository+" · Shared settings: "+(Object.keys(p.settings).join(", ")||"None"));
            row.addButton(b=>b.setButtonText("Remove").setDisabled(this.pending).onClick(()=>{this.draft=this.draft.filter(d=>d.id!==p.id);this.render();}));
            if(p.id==="timeline-gantt-view"&&p.repository==="kjgoodrick/obsidian-time-and-line-planning"){
                new Setting(el).setName("Share Timeline Settings").setDesc("Week start, dependency and lock property names, and bar labels.")
                    .addToggle(t=>t.setValue(!!Object.keys(p.settings).length).setDisabled(this.pending)
                        .onChange(on=>this.action(async()=>{p.settings=on?await this.sync.captureSettings(p):{};})));
            }
        }
        const installed=[...this.sync.host.enabledPlugins].filter(id=>id!=="team-relay-sync"&&!this.draft.some(d=>d.id===id));
        if(installed.length)el.createEl("h4",{text:"Add From This Device"});
        for(const id of installed){
            const m=this.sync.host.manifests[id];
            new Setting(el).setName(m?.name??id).setDesc(m?.version??id).addButton(b=>b.setButtonText("Add").setDisabled(this.pending)
                .onClick(()=>this.action(async()=>{
                    const result=await this.sync.installedDependencies(id);
                    if(!result.plugins[0])throw Error("Could not verify the installed files against a published release. Choose the source under Advanced.");
                    this.stage(result.plugins[0]);
                })));
        }
        const advanced=el.createEl("details");
        advanced.createEl("summary",{text:"Advanced · GitHub Release"});
        new Setting(advanced).setName("Repository").addText(t=>t.setValue(this.repository).setPlaceholder("owner/repository").onChange(v=>{this.repository=v.trim();}));
        new Setting(advanced).setName("Release Tag").setDesc("Leave blank for the latest published release with Obsidian files.").addText(t=>t.setValue(this.tag).onChange(v=>{this.tag=v.trim();}));
        new Setting(advanced).addButton(b=>b.setButtonText("Add Release").setDisabled(this.pending).onClick(()=>this.action(async()=>{
            this.stage(await resolveRelease(this.repository,this.tag,this.sync.request));
        })));
        if(dirty) {
            const removed=setup.plugins.filter(p=>!this.draft.some(d=>d.id===p.id));
            if(removed.length)el.createDiv({text:"Removing · "+removed.map(p=>p.name).join(", ")});
            el.createDiv({text:"Unpublished changes will be discarded if you leave this tab.",cls:"relay-ui-caption"});
        }
        new Setting(el).addButton(b=>b.setButtonText("Discard Changes").setDisabled(this.pending||!dirty).onClick(()=>{
            this.copyPublished();this.message="";this.render();
        })).addButton(b=>b.setButtonText("Publish Requirements").setCta().setDisabled(this.pending||!dirty)
            .onClick(()=>this.action(async()=>{
                this.setup=await this.sync.publish(scope,setup,this.draft);
                this.copyPublished();this.editing=false;
                this.states=await this.sync.inspect(scope,this.setup);
                this.message="Requirements published. Review this device separately.";
            })));
        new Setting(el).addButton(b=>b.setButtonText("Reload Published Setup").setDisabled(this.pending||dirty).onClick(()=>this.reload()));
    }
}
