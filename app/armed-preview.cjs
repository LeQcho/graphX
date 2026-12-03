'use strict';
const {createHash}=require('node:crypto');
const {expandCue,nextPlayable}=require('./model.cjs');
// Match the target of the next conductor GO, including its first activation.
function armedPreview(state){
 const {project,playback,selectedId}=state;
 const id=playback.enabled?playback.nextId:nextPlayable(project,Math.max(0,project.cues.findIndex(c=>c.id===selectedId)));
 const cue=project.cues.find(c=>c.id===id);
 if(!cue||cue.type==='note')return null;
 // A scene may be empty or have a layer conflict while the operator is composing it.
 // Preparation reports the error; the studio must still receive the rest of the state.
 let cues;
 try{cues=expandCue(project,cue);}catch{return null;}
 const key=createHash('sha256').update(JSON.stringify([project.id,cue,cues])).digest('hex');
 return {id:cue.id,label:cue.label,key,cues};
}
module.exports={armedPreview};
