'use strict';

// Bench-only direct cut; acceptance of a production configuration is a separate measurement.
const fs=require('node:fs/promises');
const path=require('node:path');
const { createAtemCut }=require('../app/atem-cut.cjs');
async function main() {
  const [action,profileFile,dataDir,intentFile,...extra]=process.argv.slice(2);
  if(action!=='--bench-cut' || !profileFile || !dataDir || !intentFile || extra.length) {
    throw Error('Usage : node scripts/atem-rehearsal-cut.cjs --bench-cut PATCH.json DOSSIER_PERSISTANT INTENTION.json');
  }
  const parse=async file=>JSON.parse(await fs.readFile(file,'utf8'));
  const [profile,request]=await Promise.all([parse(profileFile),parse(intentFile)]);
  const binary=path.resolve(__dirname,'../build/graphx-atem-cut');
  const result=await createAtemCut({binary,dataDir,profile}).execute(request);
  console.log(JSON.stringify(result));
  if(result.state!=='confirmed')process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
