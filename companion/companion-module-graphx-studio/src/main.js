'use strict';
const {InstanceBase,InstanceStatus}=require('@companion-module/base');
const {GraphXClient}=require('./client');const {variables}=require('./control');const {definitions}=require('./definitions');
const {playoutVariables}=require('./playout');
const {ArmedPreviewClient}=require('./armed-preview');
class GraphXInstance extends InstanceBase{
 async init(config){await this.configUpdated(config);}
 getConfigFields(){return [{type:'static-text',id:'info',label:'graphX Studio',value:'Companion et graphX sur le même ordinateur. GraphX 2.0 ajoute le lecteur indépendant et le GO conditionné à la première image prête. Les actions existantes restent compatibles avec graphX 0.3. Aucun pilote Stream Deck supplémentaire requis par ce module.',width:12},{type:'number',id:'port',label:'Port du moteur graphX',default:4318,min:1,max:65535,width:6}];}
 async configUpdated(config){await this.destroy();this.config=config;this.signature='';this.oldVars=new Set();this.lastValues={};this.client=new GraphXClient({port:Number(config.port)||4318});this.armedPreview=new ArmedPreviewClient(()=>this.checkFeedbacks('armedPreview'));definitions(this);
  this.client.on('status',(online,error)=>{this.armedPreview.update(this.client);this.updateStatus(online?InstanceStatus.Ok:InstanceStatus.ConnectionFailure,error);this.setVariableValues({connected:online?1:0,...(!online?{...playoutVariables(null),last_error:error||'Moteur déconnecté'}:{last_error:''})});if(!online)this.lastValues={};this.checkAllFeedbacks();});
  this.client.on('state',s=>{const signature=JSON.stringify([s.project.id,s.project.layerNames,s.project.cues.map(c=>[c.id,c.label,c.type,c.group]),s.playout?.assets.map(a=>[a.id,a.name]),s.playout?.playlists.map(p=>[p.id,p.name]),s.playout?.audio?.devices?.map(d=>[d.deviceId,d.label]),s.rundown?.entries.map(e=>[e.id,e.label])]);if(signature!==this.signature){this.signature=signature;definitions(this);}this.refresh();});
  this.updateStatus(InstanceStatus.Connecting);this.client.start();this.interval=setInterval(()=>this.refresh(),250);
 }
 refresh(){this.armedPreview?.update(this.client);if(!this.client?.online||!this.client.state)return;const values={...variables(this.client.state,this.client.now()),...playoutVariables(this.client.state.playout,this.client.state.rundown)};const currentKeys=new Set(Object.keys(values));for(const key of this.oldVars)if(!(key in values))values[key]='';this.oldVars=currentKeys;const changed=Object.fromEntries(Object.entries(values).filter(([k,v])=>this.lastValues[k]!==v));this.lastValues=values;if(Object.keys(changed).length)this.setVariableValues(changed);this.checkAllFeedbacks();}
 async destroy(){clearInterval(this.interval);this.armedPreview?.stop();if(this.client){this.client.removeAllListeners();this.client.stop();this.client=null;}}
}
module.exports=GraphXInstance;
module.exports.UpgradeScripts=[];
