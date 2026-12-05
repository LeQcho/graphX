'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const {version} = require('../package.json');

async function release() {
  const name = 'GraphX-'+version+'-macOS-arm64';
  const releases = path.join(root,'release');
  const files = [name,name+'.zip',name+'.zip.sha256'];
  fs.mkdirSync(releases,{recursive:true});
  if (files.some(file => fs.existsSync(path.join(releases,file)))) {
    throw Error('Un kit de cette version existe déjà. Conserver le kit précédent ou choisir un nouveau numéro de candidate.');
  }
  const stage = fs.mkdtempSync(path.join(releases,'.distribution-'));
  const published=[];
  try {
    const kit = path.join(stage,name);
    execFileSync(process.execPath,[path.join(__dirname,'package.cjs')],{
      cwd:root,env:{...process.env,GRAPHX_RELEASE_DIR:kit},stdio:'inherit'
    });
    const info = path.join(kit,'LIRE-MOI.md');
    fs.writeFileSync(info,fs.readFileSync(info,'utf8').replace(/\]\(([\w.-]+\.md)\)/g,
      (_,file)=>'](GraphX-'+version+'.app/Contents/Resources/app/docs/v2/'+file+')'));
    const zip = path.join(stage,name+'.zip');
    execFileSync('/usr/bin/ditto',['-c','-k','--sequesterRsrc','--keepParent',kit,zip]);
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(zip)) hash.update(chunk);
    const digest = hash.digest('hex');
    fs.writeFileSync(zip+'.sha256',digest+'  '+name+'.zip\n');
    for (const file of files) {
      fs.renameSync(path.join(stage,file),path.join(releases,file));
      published.push(file);
    }
    console.log(digest+'  '+path.join(releases,name+'.zip'));
  } catch (error) {
    for (const file of published.reverse())
      fs.renameSync(path.join(releases,file),path.join(stage,file));
    throw error;
  } finally { fs.rmSync(stage,{recursive:true,force:true}); }
}

release().catch(error=>{console.error(error.message);process.exitCode=1;});
