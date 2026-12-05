"""Run both distributed Mac applications against disposable show profiles."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.request import build_opener, ProxyHandler, Request
from urllib.error import HTTPError
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
HTTP = build_opener(ProxyHandler({}))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def engine_modules(bundle):
    resources = bundle / "Contents/Resources"
    files = [resources / "app/package.json"]
    for folder in ("app/app", "app/web", "app/scripts", "bin"):
        files.extend(p for p in (resources / folder).rglob("*") if p.is_file())
    digest = hashlib.sha256()
    for file in sorted(files):
        digest.update(file.relative_to(resources).as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(file.read_bytes()).digest())
    return {"files": len(files), "sha256": digest.hexdigest()}


def api(url, route, body=None, mime="application/json", binary=False):
    data = json.dumps(body).encode() if isinstance(body, dict) else body
    request = Request(url + route, data=data, headers={"Content-Type": mime})
    with HTTP.open(request, timeout=30) as reply:
        raw = reply.read()
        return raw if binary else json.loads(raw)


def until(fn, description, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = fn()
        if value:
            return value
        time.sleep(0.06)
    raise RuntimeError(description)


@contextmanager
def engine(bundle, profile, scratch, name):
    profile.mkdir(exist_ok=True)
    pointer = scratch / (name + ".url")
    with (scratch / (name + ".log")).open("wb") as log:
        proc = subprocess.Popen([str(bundle / "Contents/MacOS/graphX")], stdout=log, stderr=subprocess.STDOUT,
                                env={**os.environ, "GRAPHX_DATA_DIR": str(profile), "GRAPHX_URL_FILE": str(pointer),
                                     "GRAPHX_PORT": "49488", "GRAPHX_NO_OPEN": "1"})
        try:
            def port():
                if proc.poll() is not None:
                    raise RuntimeError((scratch / (name + ".log")).read_text()[-1500:])
                return pointer.exists() and pointer.read_text().strip()
            url = until(port, "Le paquet ne démarre pas.")
            until(lambda: api(url, "/api/state")["status"]["render"].get("lastTick"), "Rendu indisponible.")
            s = api(url, "/api/state")
            assert not s["live"] and not s["status"]["output"]["running"]
            yield url
            assert not api(url, "/api/state")["status"]["output"]["running"]
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
                raise


def snapshot(profile, dest):
    dest.mkdir()
    for name in ("project.json", "project.json.bak", "media", "backups"):
        item = profile / name
        if item.is_dir():
            shutil.copytree(item, dest / name)
        elif item.is_file():
            shutil.copy2(item, dest / name)


def read_media(url, project):
    return {f: sha(api(url, "/media/" + f, binary=True)) for f in {c.get("media") for c in project["cues"]} if f}


def mire(url, project):
    picture = lambda: sha(api(url, "/api/program.png", binary=True))
    original = picture()
    cue = next(c["id"] for c in project["cues"] if c["type"] == "image" and c.get("media"))
    api(url, "/api/action", {"type": "go", "id": cue})
    until(lambda: picture() != original, "Pas de mire en sortie.")
    time.sleep(1.7)
    result = picture()
    api(url, "/api/action", {"type": "clear"})
    until(lambda: picture() == original, "La transparence ne revient pas.")
    return [original, result]


def check(reference, candidate, scratch):
    for bundle in (reference, candidate):
        subprocess.run(["codesign", "--verify", "--deep", "--strict", str(bundle)], check=True)
    archive = (ROOT / "tests/fixtures/v1/media.graphx").read_bytes()
    source = scratch / "v1"
    with engine(reference, source, scratch, "reference") as url:
        assert api(url, "/api/diagnostics")["version"] == "0.4.2"
        api(url, "/api/archive", archive, "application/octet-stream")
        project = api(url, "/api/state")["project"]
        media = read_media(url, project)
        renders = mire(url, project)
        until(lambda: json.loads((source / "project.json").read_bytes()) == project, "Sauvegarde V1")
    original_hash = sha((source / "project.json").read_bytes())
    candidate_profile = scratch / "v2"
    snapshot(source, candidate_profile)
    with engine(candidate, candidate_profile, scratch, "upgrade") as url:
        version = api(url, "/api/diagnostics")["version"]
        assert version.startswith("2.0.")
        assert api(url, "/api/state")["project"] == project and read_media(url, project) == media
        assert mire(url, project) == renders
        for page in ["/", "/production.html", "/playout.html", "/rundown.html"]:
            assert b'<!doctype html' in api(url, page, binary=True).lower()
        def state():
            return api(url, "/api/v2/state")
        def command(kind, **fields):
            s = state()
            return api(url, "/api/v2/commands", {"type": kind, "sessionId": s["sessionId"],
                       "generation": s["generation"], "requestId": str(uuid4()), **fields})
        def prod(kind, **fields):
            s = api(url, "/api/v2/production")
            return api(url, "/api/v2/production", {"type":kind, "sessionId":s["sessionId"],"requestId":str(uuid4()),**fields})
        def upload(path, mime):
            return api(url, "/api/v2/assets?name=Epreuve."+path.suffix[1:], path.read_bytes(), mime)["asset"]["id"]
        until(lambda:state()["decoderConnected"], "Décodeur initial de la candidate indisponible.")
        assert state()["state"] == "Idle" and state()["audio"]["muted"]
        try:
            command("playout.take")
        except HTTPError as error:
            assert error.code == 409
        else:
            raise AssertionError("GO autorisé sans CUE dans le paquet.")
        initial_route=api(url,"/api/v2/production")
        assert not initial_route["qualified"]["armed"] and initial_route["mode"]=="A"
        asset = upload(ROOT / "tests/fixtures/playout/noir-rouge-son.mp4", "video/mp4")
        wipe = upload(ROOT / "tests/fixtures/playout/stinger-4444.mov", "video/quicktime")
        prod("configure",profile={"mode":"B","entryAsset":wipe,"exitAsset":wipe,"entryCutMs":400,"exitCutMs":400})
        manifest = api(url, "/api/v2/stingers/"+wipe+"/manifest.json")
        assert len(manifest["frames"]) == 25
        command("playout.cue",assetId=asset,inMs=505)
        until(lambda:state()["state"]=="Cued","Première image non confirmée dans le paquet.")
        cued=state()
        assert cued["firstFrameReady"] and cued["framePtsMs"]==480
        command("playout.step",direction=1)
        until(lambda:state()["state"]=="Cued","Pas à pas aller")
        assert state()["framePtsMs"]==520
        command("playout.step",direction=-1)
        until(lambda:state()["state"]=="Cued","Pas à pas retour")
        cued=state()
        assert cued["framePtsMs"]==480 and cued["firstFrameReady"]
        assert api(url,"/api/v2/playout/preview.png?generation="+str(cued["generation"]),binary=True).startswith(b'\x89PNG')
        assert sha(api(url,"/api/program.png",binary=True))==renders[0]
        command("playlist.set",expectedIds=[],ids=[asset,wipe])
        def append(kind,target):
            rundown=api(url,"/api/v2/rundown")
            return api(url,"/api/v2/rundown/commands",{"sessionId":rundown["sessionId"],"epoch":rundown["epoch"],
                       "requestId":str(uuid4()),"type":"add","kind":kind,"targetId":target,"projectId":project["id"]})
        append("video",asset)
        append("graphic",project["cues"][0]["id"])
        prod("transition.in",generation=cued["generation"])
        until(lambda:api(url,"/api/v2/production")["owned"] and not api(url,"/api/v2/production")["transition"],"Entrée sous stinger")
        assert sha(api(url,"/api/program.png",binary=True))!=renders[0]
        prod("transition.out",generation=state()["generation"])
        until(lambda:state()["state"]=="Idle" and not api(url,"/api/v2/production")["transition"],"Retour sous stinger")
        # The HTTP state and Electron's next offscreen paint arrive independently.
        started_paint=time.monotonic()
        until(lambda:sha(api(url,"/api/program.png",binary=True))==renders[0],
              "Image transparente non retrouvée sur le compositeur après OUT.",timeout=1)
        paint_wait=round((time.monotonic()-started_paint)*1000)
        api(url, "/api/action", {"type": "rename", "name": "Répétition de repli 2.0"})
        changed = api(url, "/api/state")["project"]
        portable = api(url, "/api/archive", binary=True)
        assert changed == {**project, "name": "Répétition de repli 2.0"}
    # Exercise the CLI and Node runtime actually shipped inside the signed application.
    show = scratch/"temoin.gxshow"
    restored_show = scratch/"spectacle"
    bundled = [str(candidate/"Contents/MacOS/graphX"),str(candidate/"Contents/Resources/app/scripts/show-archive.cjs")]
    for args in (["export",candidate_profile,show],["restore",show,restored_show]):
        subprocess.run([*bundled,*map(str,args)],env={**os.environ,"ELECTRON_RUN_AS_NODE":"1"},
                       stdout=subprocess.PIPE,check=True,timeout=40)
    with engine(candidate, restored_show, scratch, "spectacle") as url:
        assert api(url,"/api/state")["project"]["name"] == changed["name"]
        restored = api(url,"/api/v2/state")
        assert restored["playlist"] == [asset,wipe] and restored["state"] == "Idle"
        assert restored["audio"]["muted"] and not restored["firstFrameReady"]
        restored_rundown = api(url,"/api/v2/rundown")
        assert [e["targetId"] for e in restored_rundown["entries"]] == [asset,project["cues"][0]["id"]]
        assert restored_rundown["armedId"] is None
    restore = scratch / "repli"
    snapshot(source, restore)
    start = time.monotonic()
    with engine(reference, restore, scratch, "repli") as url:
        assert api(url, "/api/state")["project"] == project and read_media(url, project) == media
        elapsed = round((time.monotonic() - start) * 1000)
        assert mire(url, project) == renders
    with engine(reference, scratch/"vierge", scratch, "export") as url:
        api(url, "/api/archive", portable, "application/octet-stream")
        assert api(url, "/api/state")["project"] == changed and read_media(url, changed) == media
    assert sha((source/"project.json").read_bytes()) == original_hash
    info=plistlib.loads((candidate/"Contents/Info.plist").read_bytes())
    return {"result":"PASS","version":version,"build":info["CFBundleVersion"],"bundleId":info["CFBundleIdentifier"],
            "engineModules":engine_modules(candidate),
            "reference":"0.4.2","fixtureSha256":sha(archive),"graphicsFrameSha256":renders,"media":media,
            "firstFrame":{"requestedMs":505,"heldPtsMs":cued["framePtsMs"],"stepForwardPtsMs":520,"stepBackPtsMs":480},"proResFrames":len(manifest["frames"]),
            "exitToObservedTransparentPNGMs":paint_wait,
            "restartToVerifiedProfileMs":elapsed,"hardwareOutputsStarted":False,
            "checks":["Cold start, separate profiles and code signatures","Unprepared GO rejected and physical ATEM disarmed","Graphics and asset hashes preserved",
                      "Four operator pages in bundle","Bundled 4444 decoder, native program and full entry/exit",
                      "Complete show exported and restored by the archive CLI inside the bundle",
                      "Original witness restored with 0.4.2","Edited portable V1 export reopened by 0.4.2"]}


if __name__ == "__main__":
    if len(sys.argv)!=3:
        sys.exit("Usage: verify-packaged-v2.py reference.app candidate.app")
    with tempfile.TemporaryDirectory(prefix="graphx-repli-") as tmp:
        print(json.dumps(check(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), Path(tmp)),ensure_ascii=False,indent=2))
