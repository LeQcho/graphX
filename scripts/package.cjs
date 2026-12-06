'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {version} = require('../package.json');

const root = path.resolve(__dirname,'..');
const release = path.resolve(process.env.GRAPHX_RELEASE_DIR || path.join(root,'release','GraphX-'+version+'-local'));
const name = process.env.GRAPHX_APP_NAME || 'GraphX-'+version+'.app';
if (path.basename(name)!==name || !name.endsWith('.app')) throw Error('Nom de bundle invalide.');
const helpers = ['graphx-output','graphx-avframes','graphx-atem-observe','graphx-atem-cut'];
const runtime = path.join(root,'build/electron/Electron.app');
const companionRoot = path.join(root,'companion/companion-module-graphx-studio');
const companionName = 'graphx-studio-'+require(path.join(companionRoot,'package.json')).version+'.tgz';
const companion = path.join(companionRoot,companionName);
for(const source of [runtime,companion,...helpers.map(h=>path.join(root,'build',h))]){
  if (!fs.existsSync(source)) throw Error('Élément du paquet absent · '+path.basename(source));
}
fs.mkdirSync(release,{recursive:true});
const temp=fs.mkdtempSync(path.join(release,'.packaging-'));
const bundle=path.join(temp,name), contents=path.join(bundle,'Contents');
const res=path.join(contents,'Resources'), payload=path.join(res,'app');

try {
  fs.cpSync(runtime,bundle,{recursive:true,verbatimSymlinks:true});
  fs.rmSync(path.join(res,'default_app.asar'),{force:true});
  fs.mkdirSync(payload);
  for (const dir of ['app','web','examples','docs']) {
    fs.cpSync(path.join(root,dir),path.join(payload,dir),{recursive:true,
      filter:file=>path.basename(file)!=='.DS_Store' && file!==path.join(root,'app/qa.cjs')});
  }
  for(const name of ['package.json','README.md','THIRD-PARTY-NOTICES.md'])
    fs.copyFileSync(path.join(root,name),path.join(payload,name));
  fs.mkdirSync(path.join(payload,'scripts'));
  fs.copyFileSync(path.join(__dirname,'show-archive.cjs'),path.join(payload,'scripts/show-archive.cjs'));
  fs.mkdirSync(path.join(res,'bin'));
  for(const helper of helpers){
    const target=path.join(res,'bin',helper);
    fs.copyFileSync(path.join(root,'build',helper),target);
    fs.chmodSync(target,0o755);
  }
  fs.copyFileSync(path.join(root,'build/electron/LICENSE'),path.join(res,'LICENSE.electron.txt'));
  fs.copyFileSync(path.join(root,'build/electron/LICENSES.chromium.html'),path.join(res,'LICENSES.chromium.html'));
  fs.copyFileSync(path.join(root,'build/GraphX.icns'),path.join(res,'electron.icns'));
  const values={CFBundleName:'GraphX 2',CFBundleDisplayName:'GraphX 2',CFBundleIdentifier:'ch.graphx.engine.v2',
    CFBundleShortVersionString:version.split('-')[0],CFBundleVersion:'6',CFBundleExecutable:'graphX'};
  for(const [key,value] of Object.entries(values))
    execFileSync('/usr/libexec/PlistBuddy',['-c',`Set :${key} ${value}`,path.join(contents,'Info.plist')]);
  fs.renameSync(path.join(contents,'MacOS/Electron'),path.join(contents,'MacOS/graphX'));
  const entitlements=path.join(temp,'entitlements.plist');
  fs.writeFileSync(entitlements,'<?xml version="1.0"?><plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>');
  execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-','--entitlements',entitlements,bundle],{stdio:'inherit'});
  execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{stdio:'inherit'});

  // Keep the V1 distribution and its original files alongside the versioned kit.
  const destination=path.join(release,name);
  if(fs.existsSync(destination))fs.renameSync(destination,path.join(release,'GraphX-previous-'+Date.now()+'.app'));
  fs.renameSync(bundle,destination);
  fs.mkdirSync(path.join(release,'Companion'),{recursive:true});
  fs.copyFileSync(companion,path.join(release,'Companion',companionName));
  const profiles=path.join(root,'companion/profiles');
  for(const file of fs.readdirSync(profiles).filter(name=>name.endsWith('.companionconfig')))
    fs.copyFileSync(path.join(profiles,file),path.join(release,'Companion',file));
  fs.cpSync(path.join(root,'examples'),path.join(release,'Exemples'),{recursive:true,filter:f=>path.basename(f)!=='.DS_Store'});
  fs.copyFileSync(path.join(root,'tests/fixtures/playout/noir-rouge-son.mp4'),path.join(release,'Exemples','Clip-noir-rouge.mp4'));
  fs.copyFileSync(path.join(root,'tests/fixtures/playout/stinger-4444.mov'),path.join(release,'Exemples','Stinger-4444.mov'));
  fs.copyFileSync(path.join(root,'tests/fixtures/playout/stinger-son-4444.mov'),path.join(release,'Exemples','Stinger-son-4444.mov'));
  fs.copyFileSync(path.join(root,'docs/v2/VERSION_2.md'),path.join(release,'LIRE-MOI.md'));
  console.log(destination);
} finally {fs.rmSync(temp,{recursive:true,force:true});}
