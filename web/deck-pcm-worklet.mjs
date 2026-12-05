// Fixed 20 ms packets, 48 kHz stereo. The worklet runs on the browser audio thread.
// The output node is connected only to a sink-less audio context for embedded playback.
class EmbeddedPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new ArrayBuffer(960 * 4);
    this.view = new DataView(this.buffer);
    this.offset = 0;
  }
  process(inputs) {
    const [left, right = left] = inputs[0] || [];
    if (!left) return true;
    for (let i=0;i<left.length;i++) {
      const l = Math.min(1,Math.max(-1,left[i])), r = Math.min(1,Math.max(-1,right[i]));
      this.view.setInt16(this.offset,Math.round(l*(l<0?32768:32767)),true);
      this.view.setInt16(this.offset+2,Math.round(r*(r<0?32768:32767)),true);
      this.offset += 4;
      if (this.offset === this.buffer.byteLength) {
        this.port.postMessage(this.buffer,[this.buffer]);
        this.buffer = new ArrayBuffer(960*4); this.view = new DataView(this.buffer); this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('graphx-embedded-pcm',EmbeddedPCM);
