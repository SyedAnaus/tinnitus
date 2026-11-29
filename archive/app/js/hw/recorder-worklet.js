// Runs on the audio thread: forwards microphone samples together with the audio-clock frame number of
// the first sample, so recordings line up exactly with sounds scheduled on the same AudioContext.

class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Float32Array(2048);
    this.filled = 0;
    this.firstFrame = 0;
  }

  process(inputs) {
    const input = inputs[0][0];
    if (input) {
      if (this.filled === 0) this.firstFrame = currentFrame;
      this.chunk.set(input, this.filled);
      this.filled += input.length;
      if (this.filled + input.length > this.chunk.length) {
        this.port.postMessage({ frame: this.firstFrame, data: this.chunk.slice(0, this.filled) });
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("recorder", Recorder);
