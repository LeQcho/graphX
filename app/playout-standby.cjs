'use strict';

const { randomUUID } = require('node:crypto');
const { trimSettings, fault } = require('./playout-library.cjs');

function confirmsFrame(target, report) {
  const pos = report.positionMs;
  return Number.isFinite(pos) && Math.abs(pos - target.positionMs) <= 1 &&
    Number.isFinite(report.durationMs) && report.durationMs > target.positionMs &&
    (target.outMs === null || target.outMs <= report.durationMs + 1) &&
    Math.max(target.fadeInMs ?? 0, target.fadeOutMs ?? 0) <= (target.outMs ?? report.durationMs) - target.inMs + 1 &&
    Number.isSafeInteger(report.width) && report.width > 0 && Number.isSafeInteger(report.height) && report.height > 0 &&
    Number.isFinite(report.framePtsMs) && report.framePtsMs >= 0 && report.framePtsMs <= pos + 1 &&
    (report.frameEndMs == null ? Math.abs(report.framePtsMs - pos) <= 1 :
      Number.isFinite(report.frameEndMs) && report.frameEndMs > pos);
}

function createStandby({ library, send, changed, sessionId, timeoutMs }) {
  let slot = null;
  let timer, verification;
  function cancelDecoder(id) {
    // Cleanup of a private reservation also runs while its renderer is disconnecting.
    try { send({ type:'cancelNext', sessionId, nextId:id }); } catch {}
  }
  function reset(notifyDecoder = true) {
    const old = slot;
    slot = null;
    clearTimeout(timer);
    verification?.abort();
    if (notifyDecoder && old) cancelDecoder(old.id);
  }
  function error(id, reason) {
    if (slot?.id !== id) return;
    clearTimeout(timer);
    verification?.abort();
    slot.state = 'Error';
    slot.error = String(reason).slice(0, 300);
    cancelDecoder(id);
    changed();
  }
  function requireId(id) {
    if (!slot || slot.id !== id) throw fault(409, 'La préparation suivante a changé. Recharge le lecteur.');
    return slot;
  }
  function unchanged(s) {
    try { return library.stamp(library.find(s.assetId)) === s.stamp; }
    catch { return false; }
  }
  return {
    snapshot() {
      if (!slot) return null;
      const { stamp, ...publicState } = slot;
      return publicState;
    },
    prepare(command) {
      if (command.expectedNextId !== (slot?.id || null)) throw fault(409, 'Un autre opérateur a changé le clip suivant.');
      const asset = library.find(command.assetId);
      if (!asset) throw fault(404, 'Vidéo suivante absente de la bibliothèque.');
      const trim = trimSettings(command, asset);
      const stamp = library.stamp(asset);
      reset();
      const id = randomUUID();
      slot = { id, assetId:asset.id, state:'Preparing', ...trim, positionMs:trim.inMs, framePtsMs:null, durationMs:null, error:null, stamp };
      verification = new AbortController();
      function requestFrame() {
        if (slot?.id !== id || verification.signal.aborted) return;
        try {
          timer = setTimeout(() => error(id, 'Première image du clip suivant non confirmée.'), timeoutMs);
          timer.unref();
          send({ type:'prepareNext', nextId:id, sessionId, assetId:asset.id, url:asset.url, ...trim, positionMs:trim.inMs });
        } catch (e) { error(id, e.message); }
      }
      if (library.verified.get(asset.id) === stamp) requestFrame();
      else library.verify(asset, stamp, verification.signal).then(requestFrame, e => error(id, e.message));
      changed();
    },
    report(msg) {
      if (!slot || msg.nextId !== slot.id || msg.sessionId !== sessionId || slot.state === 'Error') return false;
      if (msg.type === 'error') { error(slot.id, msg.message || 'Décodage du clip suivant interrompu.'); return true; }
      if (msg.type !== 'ready' || slot.state !== 'Preparing') return false;
      if (!unchanged(slot) || !confirmsFrame(slot, msg)) { error(slot.id, 'Image suivante incompatible avec le point IN.'); return false; }
      clearTimeout(timer);
      Object.assign(slot, { state:'Cued', framePtsMs:msg.framePtsMs, durationMs:msg.durationMs });
      changed();
      return true;
    },
    cancel(id) { requireId(id); reset(); changed(); },
    claim(id) {
      const current = requireId(id);
      if (current.state !== 'Cued') throw fault(409, 'Attendre la première image du clip suivant.');
      if (!unchanged(current)) { error(id, 'Le fichier suivant a changé depuis sa préparation.'); throw fault(409, slot.error); }
      reset(false);
      return current;
    },
    reset
  };
}

module.exports = { createStandby, confirmsFrame };
