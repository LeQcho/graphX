#!/usr/bin/env python3
"""Build and validate the WinForms launcher from existing, verified Microsoft and Node distributions on macOS."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
# Hash published in https://nodejs.org/dist/v22.23.4/SHASUMS256.txt
NODE_VERSION = 'v22.23.4'
NODE_SHA256 = 'cbc74b5e0982c9dbb41525fd8fb5dcd32fbee237863f7829072f4639a1ce5f20'
FRAMEWORK = ['mscorlib', 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms',
             'System.IO.Compression', 'System.IO.Compression.FileSystem']


def digest(file):
    with file.open('rb') as src:
        h = hashlib.sha256()
        for chunk in iter(lambda: src.read(1048576), b''):
            h.update(chunk)
        return h.hexdigest()


def run(command, env):
    result = subprocess.run(list(map(str, command)), cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True)
    if result.returncode:
        raise RuntimeError(f'{Path(str(command[0])).name} exited with {result.returncode}\n{result.stdout.strip()}')
    return result.stdout


def add_file(archive, file, name):
    info = zipfile.ZipInfo(name, (1980,1,1,0,0,0))
    info.external_attr = 0o100644 << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    with archive.open(info, 'w') as dst, file.open('rb') as src:
        shutil.copyfileobj(src, dst)


def build(args, work):
    version = json.loads((ROOT/'package.json').read_text())['version']
    numeric = version.split('-', 1)[0].split('+', 1)[0]
    if len(numeric.split('.')) != 3 or not all(i.isdigit() for i in numeric.split('.')):
        raise ValueError('Expected package major.minor.patch')
    assembly_version = numeric + '.0'
    env = dict(os.environ, DOTNET_CLI_HOME=str(work/'cli'), DOTNET_NOLOGO='1',
               DOTNET_CLI_TELEMETRY_OPTOUT='1', DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1')
    sdk = args.dotnet.parent/'sdk'/args.sdk_version
    compiler = sdk/'Roslyn/bincore/csc.dll'
    sdk_info = json.loads((sdk/'dotnet.runtimeconfig.json').read_text())
    framework_version = sdk_info['runtimeOptions']['framework']['version']
    netcore = args.dotnet.parent/'packs/Microsoft.NETCore.App.Ref'/framework_version/'ref/net8.0'
    if not compiler.is_file() or not (netcore/'System.Runtime.dll').is_file():
        raise ValueError('Provide the existing Microsoft .NET 8 SDK and reference pack')
    appfiles = work/'staged'
    source_index = json.loads(run([args.test_node, 'scripts/verify-windows-host.cjs', '--stage', appfiles], env))
    if digest(args.node_zip) != NODE_SHA256:
        raise ValueError('Node Windows distribution hash mismatch')
    with zipfile.ZipFile(args.node_zip) as node:
        for name, dest in [('node.exe','node.exe'), ('LICENSE','LICENSE-Node.txt')]:
            (appfiles/dest).write_bytes(node.read('node-'+NODE_VERSION+'-win-x64/'+name))
    payload = work/'runtime.zip'
    staged_hashes = {}
    with zipfile.ZipFile(payload, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for file in sorted(appfiles.rglob('*')):
            if not file.is_file():
                continue
            name = file.relative_to(appfiles).as_posix()
            staged_hashes[name] = digest(file)
            add_file(z, file, name)
    icon = work/'graphX.ico'
    png_file = work/'graphX-256.png'
    run(['/usr/bin/sips','-z','256','256','-s','format','png',ROOT/'web/app-icon.png','--out',png_file],env)
    png = png_file.read_bytes()
    if png[:8]!=b'\x89PNG\r\n\x1a\n' or struct.unpack('>II',png[16:24])!=(256,256):
        raise ValueError('Unexpected icon image')
    icon.write_bytes(struct.pack('<HHHBBBBHHII',0,1,1,0,0,0,0,1,32,len(png),22)+png)
    version_file = work/'AssemblyVersion.cs'
    version_file.write_text('[assembly: System.Reflection.AssemblyVersion("'+assembly_version+'")]\n')
    exe = work/('GraphX-'+version+'-Windows-x64.exe')
    csc = [args.dotnet,compiler,'/nologo','/nostdlib+','/deterministic+','/optimize+',
           '/pathmap:'+str(work)+'=/_build,'+str(ROOT)+'=/_src']
    run([*csc,'/target:winexe','/platform:x64','/out:'+str(exe),'/win32icon:'+str(icon),
         '/resource:'+str(payload)+','+digest(payload)+'.zip',
         *['/reference:'+str(args.framework/(lib+'.dll')) for lib in FRAMEWORK],
         ROOT/'scripts/windows/Launcher.cs',version_file],env)
    inspector = work/'InspectPayload.dll'
    run([*csc,'/target:exe','/out:'+str(inspector),*['/reference:'+str(f) for f in sorted(netcore.glob('*.dll'))],
         ROOT/'scripts/windows/InspectPayload.cs'],env)
    (work/'InspectPayload.runtimeconfig.json').write_text(json.dumps({'runtimeOptions':{
        'tfm':'net8.0','framework':{'name':'Microsoft.NETCore.App','version':framework_version}}}))
    extracted = work/'extracted'
    pe = json.loads(run([args.dotnet,inspector,exe,extracted,assembly_version],env))
    if pe['filesSHA256'] != staged_hashes:
        raise ValueError('File digest mismatch after .NET extraction of the compiled PE')
    host = json.loads(run([args.test_node,'scripts/verify-windows-host.cjs','--from-extracted',extracted],env))
    if host['result'] != 'PASS':
        raise ValueError('Extracted host failed its exercise')
    report={'version': version,'candidate':exe.name,'sha256':digest(exe),'bytes':exe.stat().st_size,'sdk':args.sdk_version,
            'framework':'.NET Framework 4.8','nodeWindows':NODE_VERSION,'nodeZipSHA256':NODE_SHA256,
            'sources':source_index,'pe':pe,'host':host}
    output = args.output.resolve()
    if output.exists():
        raise FileExistsError('Refusing to overwrite '+str(output))
    output.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent,prefix='.graphx-windows-') as staged:
        out = Path(staged)/output.name
        out.mkdir()
        shutil.copyfile(exe,out/exe.name)
        (out/'SHA256SUMS.txt').write_text(report['sha256']+'  '+exe.name+'\n')
        guide=out/'LIRE-MOI.txt'
        guide.write_text(f'GraphX {version} — Windows x64\n\n'
            'Extraire les fichiers du ZIP. Lancer le fichier .exe sur un poste de répétition Windows x64 avec .NET Framework 4.8. '
            'Le moteur contient Node.js, le tournoi de démonstration, la page Companion XL et le module GraphX 2.0.0. '
            'Le Studio s’ouvre dans le navigateur. Garder la fenêtre du moteur ouverte pendant l’utilisation.\n\n'
            'Le profil V2 se trouve dans %LOCALAPPDATA%\\GraphX 2\\Studio. Pour reprendre un tournoi V1, exporter le .graphx dans la V1 puis l’ouvrir dans le Studio V2 hors antenne. '
            'Le bouton Fichiers du tournoi ouvre les fichiers Companion et le projet exemple.\n\n'
            'Ce paquet Windows fonctionne en mode Web : conduite graphique historique, sortie OBS et Companion. '
            'Le GO du lecteur indépendant requiert le moteur macOS avec décodeur.\n\n'
            'Le binaire WinForms a été compilé et inspecté, et son contenu extrait a été testé sur macOS. '
            'Le premier lancement, le navigateur par défaut, le rendu et OBS sur Windows x64 restent à qualifier. '
            'La candidate est fournie sans signature Authenticode. SHA256SUMS.txt donne l’empreinte de l’exécutable.\n',encoding='utf-8')
        kit=out/(exe.stem+'.zip')
        with zipfile.ZipFile(kit,'w') as archive:
            for file in [out/exe.name,guide,out/'SHA256SUMS.txt']:
                add_file(archive,file,file.name)
        with zipfile.ZipFile(kit) as archive:
            if archive.testzip() is not None or hashlib.sha256(archive.read(exe.name)).hexdigest()!=report['sha256']:
                raise ValueError('Distribution ZIP differs from the verified launcher')
        report['kit']={'name':kit.name,'sha256':digest(kit),'bytes':kit.stat().st_size}
        (out/(kit.name+'.sha256')).write_text(report['kit']['sha256']+'  '+kit.name+'\n')
        out.rename(output)
    return report


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    for key in ['dotnet','framework','node-zip','test-node','output']:
        cli.add_argument('--'+key,type=lambda p:Path(p).expanduser().resolve(),required=True)
    cli.add_argument('--sdk-version',default='8.0.428')
    args=cli.parse_args()
    with tempfile.TemporaryDirectory(prefix='graphx-cross-') as temp:
        print(json.dumps(build(args,Path(temp)),indent=2,ensure_ascii=False))


if __name__=='__main__':
    main()
