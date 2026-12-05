const panels = {
  playout: {left:'Largeur du moniteur', defaults:52, actions:[['cue','CUE sélection'],['take','GO vidéo'],['pause','Pause'],['stop','Stop vidéo']]},
  production: {left:'Largeur du routage', defaults:50, actions:[['take','GO entrée'],['return','Retour au direct'],['abort','Annuler la transition']]},
  rundown: {left:'Largeur du conducteur', defaults:65, actions:[['arm','Armer la sélection'],['go','GO du top armé'],['next','Armer suivant'],['disarm','Désarmer']]}
};
const options = document.getElementById('workspace-options');
const panel = panels[options.dataset.workspace];
const storageKey = 'graphx.v2.workspace.'+options.dataset.workspace;
const bindings = new Map();
const shortcut = n => 'Alt + Maj + '+n;
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch {}

function field(caption, control) {
  const label = document.createElement('label');
  label.append(caption,control);
  options.append(label);
}
function store() {
  try {
    localStorage.setItem(storageKey,JSON.stringify({width:Number(width.value),keys:Object.fromEntries(bindings)}));
  } catch { feedback.textContent = 'Stockage local indisponible. Réglages appliqués à cette fenêtre.'; }
}
const width = document.createElement('input');
width.type='range'; width.min='32'; width.max='68'; width.step='1';
width.value = Number.isInteger(saved.width) && saved.width>=32 && saved.width<=68 ? saved.width : panel.defaults;
const applyWidth = () => {
  document.documentElement.style.setProperty('--operator-left',width.value+'%');
  width.setAttribute('aria-valuetext',width.value+' %');
};
field(panel.left,width); applyWidth();
width.oninput = () => {applyWidth();store();};
const feedback = document.createElement('output');
feedback.setAttribute('aria-live','polite');
for (const [index,[id,action]] of panel.actions.entries()) {
  const select = document.createElement('select');
  select.append(new Option('Aucun', '0'),...Array.from({length:9},(_,i)=>new Option(shortcut(i+1),String(i+1))));
  let n = saved.keys && Object.hasOwn(saved.keys,id) ? saved.keys[id] : index+1;
  if (!Number.isInteger(n) || n<0 || n>9 || (n && [...bindings.values()].includes(n))) n=0;
  bindings.set(id,n); select.value=String(n);
  field(action,select);
  const button = document.getElementById(id);
  const annotate = value => {
    if (value) button.setAttribute('aria-keyshortcuts','Alt+Shift+'+value);
    else button.removeAttribute('aria-keyshortcuts');
  };
  annotate(n);
  select.onchange = () => {
    const next=Number(select.value);
    if (next && [...bindings].some(([other,value])=>other!==id && value===next)) {
      select.value=String(bindings.get(id)); feedback.textContent='Ce raccourci est déjà affecté dans cet espace.';return;
    }
    bindings.set(id,next); annotate(next); feedback.textContent='';store();
  };
}
options.append(feedback);
document.addEventListener('keydown',event=>{
  if (event.defaultPrevented || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey ||
      event.isComposing || event.keyCode===229 || document.querySelector('dialog[open]') ||
      event.composedPath().some(node=>node instanceof HTMLElement && (node.isContentEditable || node.matches('input,textarea,select,[role="textbox"]')))) return;
  const match=/^Digit([1-9])$/.exec(event.code);
  if (!match) return;
  const binding=[...bindings].find(([,value])=>value===Number(match[1]));
  if (!binding) return;
  event.preventDefault();
  if (!event.repeat) document.getElementById(binding[0]).click();
});
