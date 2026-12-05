const test=require('node:test'),assert=require('node:assert/strict');const {createState,act,cleanup,validateProject,cue}=require('../app/model.cjs');
test('edits never alter on-air snapshot until explicit update',()=>{const s=createState();const id=s.selectedId;act(s,{type:'go'},1000);const old=s.live[0].cue.title;act(s,{type:'edit',patch:{title:'Updated'}});assert.equal(s.live[0].cue.title,old);act(s,{type:'updateLive'});assert.equal(s.live[0].cue.title,'Updated');assert.equal(s.live[0].enteredAt,1000);});
test('replacing a layer transitions old item; other layers survive',()=>{const s=createState();act(s,{type:'go'},1000);act(s,{type:'go',id:s.project.cues[2].id},1200);act(s,{type:'go'},2000);assert.equal(s.live.length,3);assert.equal(s.live[0].exitingAt,2000);cleanup(s,2600);assert.equal(s.live.length,2);assert.equal(s.live.filter(x=>x.cue.layer===3).length,1);});
test('automatic out uses scheduled expiry, not polling time',()=>{const s=createState();act(s,{type:'edit',patch:{duration:2}});act(s,{type:'go'},1000);cleanup(s,3100);assert.equal(s.live[0].exitingAt,3000);cleanup(s,3600);assert.equal(s.live.length,0);});
test('pause and resume timer preserve remaining time',()=>{const s=createState();act(s,{type:'select',id:s.project.cues.find(c=>c.type==='timer').id});act(s,{type:'go'},1000);act(s,{type:'timerToggle'},2000);const end=s.live[0].timerEndAt;act(s,{type:'timerToggle'},12000);assert.equal(s.live[0].timerEndAt,end+10000);act(s,{type:'clear'});assert.equal(s.live.length,0);});
test('imports sanitize unsafe media paths, bad numeric values and duplicate ids',()=>{const s=createState();const p=s.project;p.cues.push({...p.cues[0],media:'../../secret',scale:NaN,layer:900});const valid=validateProject(p);assert.notEqual(valid.cues[0].id,valid.cues.at(-1).id);assert.equal(valid.cues.at(-1).media,'');assert.equal(valid.cues.at(-1).scale,1);assert.equal(valid.cues.at(-1).layer,8);});
test('ready-made PNG uses full-frame center and keeps empty text',()=>{const c=cue('image');assert.equal(c.position,'center');assert.equal(c.scale,1);assert.equal(c.opacity,1);const s=createState();act(s,{type:'add',kind:'image'});act(s,{type:'edit',patch:{title:'',x:-120,y:300}});const found=s.project.cues.find(c=>c.id===s.selectedId);assert.equal(found.title,'');assert.equal(found.x,-120);});
test('reload starts transparent even when saved project was on air',()=>{const s=createState();act(s,{type:'go'});const reloaded=createState(s.project);assert.deepEqual(reloaded.live,[]);});
test('images and logos can be shrunk to 1% while other graphics keep their existing bounds', () => {
 const state = createState();
 for (const [kind, minimum] of [['image', 0.01], ['logo', 0.01], ['lowerthird', 0.5]]) {
  act(state, {type: 'add', kind});
  const id = state.selectedId;
  act(state, {type: 'edit', id, patch: {scale: 0.01}});
  assert.equal(state.project.cues.find(cue => cue.id === id).scale, minimum);
 }
 assert.equal(createState(state.project).project.cues.find(cue => cue.type === 'image').scale, 0.01);
});

test('les mouvements de données conservent le chrono et la durée de sortie personnalisée',()=>{
 const {act,createState,cue,cleanup}=require('../app/model.cjs');
 const motion={enter:{effect:'cut',durationMs:50,curve:'linear'},exit:{effect:'slide',durationMs:1300,curve:'ease-in'},updateMs:220};
 const state=createState({schema:2,cues:[cue('stopwatch',{id:'clock',motion}),cue('score',{id:'score',motion})]});
 act(state,{type:'go',id:'clock'},1000);act(state,{type:'go',id:'score'},1050);
 const clock=state.live.find(i=>i.cue.id==='clock'),score=state.live.find(i=>i.cue.id==='score');
 act(state,{type:'stopwatchTransport',key:clock.key,operation:'start'},1100);
 const start=clock.clockStartedAt,identity=clock.key;
 act(state,{type:'edit',id:'clock',patch:{title:'Chrono corrigé'}},1800);act(state,{type:'updateLive',id:'clock'},1810);
 assert.equal(clock.key,identity);assert.equal(clock.enteredAt,1000);assert.equal(clock.clockStartedAt,start);
 assert.equal(clock.graphicUpdate.at,1810);assert.equal(clock.graphicUpdate.from[0].cue.title,'Temps de jeu');
 act(state,{type:'scoreAdjust',id:'score',side:'home',amount:1},1820);assert.equal(score.cue.scoreHome,1);assert.equal(score.graphicUpdate.from[0].cue.scoreHome,0);
 assert.equal(clock.clockStartedAt,start);cleanup(state,2040);assert.equal(clock.graphicUpdate,undefined);assert.equal(score.graphicUpdate,undefined);
 act(state,{type:'out',id:'clock'},2200);cleanup(state,3499);assert.ok(state.live.includes(clock));cleanup(state,3500);assert.ok(!state.live.includes(clock));
 act(state,{type:'edit',id:'score',patch:{motion:null}},4000);assert.ok(!Object.hasOwn(state.project.cues[1],'motion'));
});
