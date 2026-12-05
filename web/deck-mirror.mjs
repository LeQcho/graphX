// The Electron output windows share the same origin and session as the decoder.
// Pull one frame at a time per receiver so a slow display cannot build a queue.
const channelName = 'graphx-local-deck-v2';
let publisher, source, visible = false, sequence = 0, pending = new Map(), copying = false;

function serve() {
  if (!source || copying) return;
  const targets = [...pending].filter(([, last]) => last !== sequence).map(([id]) => id);
  if (!targets.length) return;
  for (const id of targets) pending.delete(id);
  const at = sequence, visibleAtCapture=visible;
  copying = true;
  createImageBitmap(source).then(bitmap => {
    try { publisher.postMessage({kind:'frame', targets, at, bitmap, visible:visibleAtCapture}); }
    finally { bitmap.close(); }
  }).catch(() => {}).finally(() => { copying = false; serve(); });
}

export function publishDeckCanvas(canvas, hasProgram) {
  source = canvas; visible=hasProgram;
  ++sequence;
  if (!publisher) {
    publisher = new BroadcastChannel(channelName);
    publisher.onmessage = ({data}) => {
      if (data.kind === 'pull' && (pending.size < 8 || pending.has(data.id))) {
        pending.set(data.id, data.at);
        serve();
      } else if (data.kind === 'leave') pending.delete(data.id);
    };
  }
  serve();
}

export function subscribeDeck(receive) {
  const channel = new BroadcastChannel(channelName), id = crypto.randomUUID();
  let at = -1;
  const pull = () => channel.postMessage({kind:'pull', id, at});
  channel.onmessage = ({data}) => {
    if (data.kind !== 'frame') return;
    if (data.targets.includes(id)) {
      at = data.at;
      try { receive(data.bitmap, data.visible); }
      finally { data.bitmap.close(); pull(); }
    } else data.bitmap.close();
  };
  pull();
  // A subscriber may be ready before the decoder or reconnect after a failed copy.
  const ticker = setInterval(pull, 500);
  return () => { clearInterval(ticker); channel.postMessage({kind:'leave', id}); channel.close(); };
}
